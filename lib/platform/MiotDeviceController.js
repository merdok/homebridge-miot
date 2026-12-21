const EventEmitter = require('events');
const fs = require('fs').promises;
const MiotDevice = require('../protocol/MiotDevice.js');
const DeviceFactory = require('../factories/DeviceFactory.js');
const MiotSpecUtils = require('../spec/MiotSpecUtils.js');
const DevTypes = require('../constants/DevTypes.js');
const Events = require('../constants/Events.js');
const Logger = require('../utils/Logger.js');
const { MiotNameResolver, resolveUrn } = require('../utils/MiotNameResolver.js');

const DEVICE_READY = 'deviceReady';

// Sets up one configured device, without Homebridge: loads its caches, creates the MiotDevice,
// identifies the device, creates its device class and the generated-name localization, and
// keeps the device info and spec caches up to date. When the device is ready it emits
// 'deviceReady'; the caller then exposes it (Homebridge accessories, CLI output, ...) and
// starts the polling.
//
//   const controller = new MiotDeviceController(new DeviceConfig(config, { storagePath }), { log });
//   controller.on(MiotDeviceController.DEVICE_READY, async device => { ...; controller.startPolling(); });
//   await controller.start();
//   ...
//   controller.stop();
//
// The 'deviceReady' listeners are awaited, and an error in one of them is logged like any other
// error while setting up the device, so it cannot become an unhandled rejection.
class MiotDeviceController extends EventEmitter {
  static DEVICE_READY = DEVICE_READY;

  // miCloudSession: a MiCloud session to use instead of the cached session file (e.g. the session
  // of the miot CLI)
  constructor(deviceConfig, { log, miCloudSession = null } = {}) {
    super();
    this.deviceConfig = deviceConfig;
    this.miCloudSession = miCloudSession;
    this.name = deviceConfig.getName();

    this.logger = new Logger(log, this.name);
    this.logger.info(`Got device configuration, initializing device with name: ${this.name}`);
    this.logger.setDeepDebugLogEnabled(deviceConfig.isDeepDebugLogEnabled());
    this.logger.setSilentLogEnabled(deviceConfig.isSilentLogEnabled());

    this.miCloudConfig = deviceConfig.createMiCloudConfig();
    this.connection = null;
    this.miotDevice = null;
    this.device = null;
    this.cachedDeviceInfo = {};
  }


  /*----------========== API ==========----------*/

  // How the device is connected, a Connection constant (null: the device decides). Must be called before start().
  setConnection(connection) {
    this.connection = connection;
  }

  // Loads the caches, creates the MiotDevice and starts identifying the device. Resolves once the
  // identification is started; 'deviceReady' follows when the device answers (it keeps retrying).
  async start() {
    await this._createDirIfNeeded(this.deviceConfig.getPrefsDir());
    await this._createDirIfNeeded(this.deviceConfig.getSpecDir());
    await this._loadDeviceInfo();
    await this._loadCachedMiCloudSession();
    this._initMiotDevice();
  }

  startPolling() {
    if (this.device && typeof this.device.startCustomPolling === 'function' && this.device.startCustomPolling()) {
      return;
    }
    this.miotDevice.startPropertyPolling();
  }

  // Stops the polling, the reconnect retries and the LAN push updates.
  stop() {
    if (this.device && typeof this.device.stopCustomPolling === 'function') {
      this.device.stopCustomPolling();
    }
    if (this.miotDevice) {
      this.miotDevice.stop();
    }
  }

  // stops the device for good and closes its connection (stop() keeps it for a restart)
  destroy() {
    if (this.device && typeof this.device.stopCustomPolling === 'function') {
      this.device.stopCustomPolling();
    }
    if (this.miotDevice) {
      this.miotDevice.destroy();
    }
  }

  getDeviceConfig() {
    return this.deviceConfig;
  }

  getLogger() {
    return this.logger;
  }

  getMiotDevice() {
    return this.miotDevice;
  }

  // The device class instance, set when the device is ready.
  getDevice() {
    return this.device;
  }

  // The cached model, device id and firmware. The object is kept up to date.
  getCachedDeviceInfo() {
    return this.cachedDeviceInfo;
  }

  isEnabled() {
    return this.deviceConfig.isEnabled();
  }


  /*----------========== SETUP ==========----------*/

  _initMiotDevice() {
    // if the user specified a model then use that, else try to get cached model
    const deviceId = this.deviceConfig.getDeviceId() || this.cachedDeviceInfo.deviceId;
    const model = this.deviceConfig.getModel() || this.cachedDeviceInfo.model;

    this.miotDevice = new MiotDevice(this.deviceConfig.getIp(), this.deviceConfig.getToken(), deviceId, model, this.name, this.logger);
    this.miotDevice.setLocalDiscovery(this.deviceConfig.getLocalDiscovery());
    this.miotDevice.setLocalSubscribe(this.deviceConfig.getLocalSubscribe());
    this.miotDevice.setPollingInterval(this.deviceConfig.getPollingInterval());
    this.miotDevice.setMiCloudConfig(this.miCloudConfig);
    this.miotDevice.setConnection(this.connection);

    this.miotDevice.on(Events.MIOT_DEVICE_IDENTIFIED, (miotDevice) => {
      this._initDevice(miotDevice).catch((err) => {
        this.logger.error(`Failed to initialize device ${this.name}: ${err.message}`);
      });
    });

    this.miotDevice.on(Events.MIOT_DEVICE_SPEC_FETCHED, (miotDevice) => {
      this._saveMiotSpec(miotDevice);
    });

    this.miotDevice.on(Events.MIOT_DEVICE_CONNECTED, (miotDevice) => {
      this._saveDeviceInfo(miotDevice);
    });

    this.miotDevice.identify();
  }

  async _initDevice(miotDevice) {
    if (this.device) {
      return;
    }

    this.logger.info('Initializing device!');
    this.device = await DeviceFactory.createDevice(miotDevice, this.deviceConfig.getSpecDir(), this.name, this.deviceConfig.isCustomAccessory(), this.logger);
    if (!this.device) {
      this.logger.warn(`Something went wrong during device creation! Initialization failed, cannot create device!`);
      return;
    }

    if (typeof this.device.setLegacyLocalControl === 'function') {
      this.device.setLegacyLocalControl(this.deviceConfig.isLegacyLocalControlEnabled());
    }
    await this.device.initDevice(this.deviceConfig.getPropertyChunkSize());
    const urn = resolveUrn(this.device.getMiotSpec(), this.device.getMiotSpecUrl());
    const nameResolver = await MiotNameResolver.create({
      language: this.deviceConfig.getNameLanguage(),
      urn,
      cacheDir: this.deviceConfig.getLocalizationDir(),
      logger: this.logger,
    }).catch((err) => {
      this.logger.warn(`Could not initialize generated-name localization: ${err.message}. Falling back to source names.`);
      return new MiotNameResolver();
    });
    this.device.setHomeKitNameResolver(nameResolver);

    if (this.device.getType() === DevTypes.UNKNOWN) {
      this.logger.warn(`Device not supported! Using a generic device with limited properties! Consider requesting device support!`);
    } else if (this.device.getType() === DevTypes.CUSTOM) {
      this.logger.info(`Successfully created a custom accessory device! It is a ${this.device.getDeviceName()}. Make sure to configure the properties and actions!`);
    } else {
      this.logger.info(`Successfully created a ${this.device.getType()} device! It is a ${this.device.getDeviceName()}.`);
    }

    for (const listener of this.listeners(DEVICE_READY)) {
      await listener(this.device, this);
    }
  }


  /*----------========== CACHES ==========----------*/

  _saveDeviceInfo(miotDevice) {
    if (miotDevice) {
      this.cachedDeviceInfo.model = miotDevice.getModel();
      this.cachedDeviceInfo.deviceId = miotDevice.getDeviceId();
      this.cachedDeviceInfo.firmwareRev = miotDevice.getFirmwareRevision();
      const deviceInfo = JSON.stringify(this.cachedDeviceInfo);
      fs.writeFile(this.deviceConfig.getDeviceInfoFile(), deviceInfo, 'utf8').then(() => {
        this.logger.debug('Successfully saved device info!');
      }).catch((err) => {
        this.logger.debug(`Could not write device info! Error: ${err}`);
      });
    }
  }

  async _loadDeviceInfo() {
    try {
      const deviceInfo = await fs.readFile(this.deviceConfig.getDeviceInfoFile(), 'utf8');
      if (deviceInfo) {
        this.cachedDeviceInfo = JSON.parse(deviceInfo);
        this.logger.debug(`Found cached device information: ${this.cachedDeviceInfo.model}`);
      }
    } catch (err) {
      this.logger.debug('No cached device info found!');
    }
  }

  async _loadCachedMiCloudSession() {
    if (this.miCloudSession) {
      this.miCloudConfig.cachedSession = this.miCloudSession;
      return;
    }
    try {
      const cachedSession = await fs.readFile(this.deviceConfig.getMiCloudSessionFile(), 'utf8');
      if (cachedSession) {
        this.miCloudConfig.cachedSession = JSON.parse(cachedSession);
        this.logger.debug(`Found cached MiCloud session from: ${this.miCloudConfig.cachedSession.loggedInAt}`);
      }
    } catch (err) {
      this.logger.debug('No cached MiCloud session found!');
    }
  }

  _saveMiotSpec(miotDevice) {
    if (miotDevice && miotDevice.getMiotSpec()) {
      MiotSpecUtils.saveCachedSpec(miotDevice.getModel(), this.deviceConfig.getSpecDir(), miotDevice.getMiotSpec(), this.logger);
    }
  }

  async _createDirIfNeeded(dir) {
    try {
      await fs.access(dir);
    } catch (err) {
      this.logger.debug(`Directory ${dir} is missing! Creating!`);
      await fs.mkdir(dir, {
        recursive: true
      });
    }
  }
}

module.exports = MiotDeviceController;
