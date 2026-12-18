const fs = require('fs').promises;
const MiotDevice = require('./lib/protocol/MiotDevice.js');
const DeviceFactory = require('./lib/factories/DeviceFactory.js');
const MiotSpecUtils = require('./lib/utils/MiotSpecUtils.js');
const DevTypes = require('./lib/constants/DevTypes.js');
const Constants = require('./lib/constants/Constants.js');
const Logger = require('./lib/utils/Logger.js');
const Events = require('./lib/constants/Events.js');
const {
  MiotNameResolver,
  resolveConfiguredNameLanguage,
  resolveUrn,
} = require('./lib/utils/MiotNameResolver.js');
const { MATTER_MODE_HAP, getMatterMode, isMatterReady } = require('./lib/matter/MatterExposure.js');
const MatterDeviceSetup = require('./lib/matter/MatterDeviceSetup.js');
const MatterStorage = require('./lib/matter/MatterStorage.js');

let Homebridge;

const PLUGIN_NAME = 'homebridge-miot';
const PLATFORM_NAME = 'miot';
function getUuidSeed(config = {}) {
  const stableId = ['string', 'number'].includes(typeof config.stableId) ? String(config.stableId).trim().toLowerCase() : '';
  if (stableId) {
    return 'stableId:' + stableId + PLATFORM_NAME;
  }
  return config.token + config.ip + (config.deviceId || '') + PLATFORM_NAME;
}

// The config entries a device cannot be created without.
function getMissingDeviceInfo(config = {}) {
  return ['ip', 'token'].filter(key => !config[key]);
}

module.exports = function(homebridge) {
  Homebridge = homebridge;
  homebridge.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, miotPlatform, true);
};


class miotDeviceController {
  constructor(log, config, globalmicloudconfig, globalNameLanguage, api) {
    this.log = log;
    this.config = config;
    this.api = api;

    this.logger = new Logger(log, config.name);

    // configuration (ip and token are checked by the platform before a controller is created)
    this.name = config.name;
    this.ip = config.ip;
    this.token = config.token;
    this.deviceId = config.deviceId;
    this.model = config.model;
    this.miCloudConfig = {};
    this.miCloudConfig.global = globalmicloudconfig;
    this.miCloudConfig.device = config.micloud;
    this.localizationLanguage = resolveConfiguredNameLanguage({
      deviceNameLanguage: config.nameLanguage,
      globalNameLanguage,
      deviceMiCloudConfig: config.micloud,
      globalMiCloudConfig: globalmicloudconfig,
    });
    this.pollingInterval = config.pollingInterval || Constants.DEFAULT_POLLING_INTERVAL;
    if (this.pollingInterval < 500) {
      this.pollingInterval = this.pollingInterval * 1000; // if less then 500 then probably those are seconds so multiply by 1000 to convert to miliseconds
    }
    this.propertyChunkSize = config.propertyChunkSize;
    this.prefsDir = config.prefsDir || api.user.storagePath() + '/.xiaomiMiot/';
    this.isCustomAccessory = config.customAccessory;
    if (this.isCustomAccessory === undefined) {
      this.isCustomAccessory = false;
    }
    this.deepDebugLog = config.deepDebugLog;
    if (this.deepDebugLog === undefined) {
      this.deepDebugLog = false;
    }
    this.silentLog = config.silentLog;
    if (this.silentLog === undefined) {
      this.silentLog = false;
    }
    this.deviceEnabled = config.deviceEnabled;
    if (this.deviceEnabled === undefined) {
      this.deviceEnabled = true;
    }

    this.logger.info(`Got device configuration, initializing device with name: ${this.name}`);

    // set deep debug log
    this.logger.setDeepDebugLogEnabled(this.deepDebugLog);
    this.logger.setSilentLogEnabled(this.silentLog);

    // check if prefs directory ends with a /, if not then add it
    if (this.prefsDir.endsWith('/') === false) {
      this.prefsDir = this.prefsDir + '/';
    }

    // spec dir to store device specs
    this.specDir = this.prefsDir + 'spec/';
    this.localizationDir = this.specDir + 'localization/';

    // create device model info file name
    this.deviceInfoFile = this.prefsDir + 'info_' + this.ip.split('.').join('') + '_' + this.token;

    // create cached micloud session file name
    this.cachedMiCloudSessionFile = api.user.storagePath() + Constants.MICLOUD_SESSION_CACHE_LOCATION;
    this.miCloudConfig.cachedSessionFile = this.cachedMiCloudSessionFile;

    // generate uuid
    const uuidSeed = getUuidSeed(config);
    this.UUID = Homebridge.hap.uuid.generate(uuidSeed);

    // Matter: the connection choice can force the MiCloud connection on or off
    this.matter = new MatterDeviceSetup({
      config,
      api,
      logger: this.logger,
      uuid: Homebridge.hap.uuid.generate(uuidSeed + ':matter'),
      roomCacheFile: this.prefsDir + 'matter_rooms_' + this.ip.split('.').join('') + '_' + this.token + '.json',
      pluginName: PLUGIN_NAME,
      platformName: PLATFORM_NAME
    });
    this.miCloudConfig.device = this.matter.adjustMiCloudConfig(config.micloud);

    // prepare variables
    this.miotDevice = undefined;
    this.device = undefined;
    this.cachedDeviceInfo = {};

    // restored cached accessory
    this.restoredCachedAccessory = null;
  }


  /*----------========== SETUP ==========----------*/

  async setupController() {
    // check if the preferences directory exists, if not then create it
    await this._createDirIfNeeded(this.prefsDir);

    // check if the spec directory exists, if not then create it recursively
    await this._createDirIfNeeded(this.specDir);

    // first try to load cached device info
    await this._loadDeviceInfo();

    // afterwards try to load a cached micloud session
    await this._loadCachedMiCloudSession();

    //init the device and start the device discovery
    this._initMiotDevice();
  }

  async _initMiotDevice() {
    // if the user specified a model then use that, else try to get cached model
    let deviceId = this.deviceId || this.cachedDeviceInfo.deviceId;
    let model = this.model || this.cachedDeviceInfo.model;

    this.miotDevice = new MiotDevice(this.ip, this.token, deviceId, model, this.name, this.logger);
    this.miotDevice.setLocalDiscovery(this.config.localDiscovery);
    this.miotDevice.setLocalSubscribe(this.config.localSubscribe);
    this.miotDevice.setPollingInterval(this.pollingInterval);
    if (this.config.localSubscribe === true && this.api && typeof this.api.on === 'function') {
      // ask the device to stop pushing to us when Homebridge stops (best effort)
      this.api.on('shutdown', () => this.miotDevice && this.miotDevice.stopLocalSubscription());
    }
    this.miotDevice.setMiCloudConfig(this.miCloudConfig);

    this.miotDevice.on(Events.MIOT_DEVICE_IDENTIFIED, async (miotDevice) => {
      // init the actual device
      this._initDevice(miotDevice).catch((err) => {
        this.logger.error(`Failed to initialize device ${this.name}: ${err.message}`);
      });
    });

    this.miotDevice.on(Events.MIOT_DEVICE_SPEC_FETCHED, (miotDevice) => {
      // save miot spec
      this._saveMiotSpec(miotDevice);
    });

    this.miotDevice.on(Events.MIOT_DEVICE_CONNECTED, (miotDevice) => {
      // save device information
      this._saveDeviceInfo(miotDevice);
    });

    this.miotDevice.identify();
  }

  async _initDevice(miotDevice) {
    if (!this.device) {
      this.logger.info('Initializing device!');
      this.device = await DeviceFactory.createDevice(miotDevice, this.specDir, this.name, this.isCustomAccessory, this.logger);
      if (this.device) {
        await this.device.initDevice(this.propertyChunkSize);
        const urn = resolveUrn(this.device.getMiotSpec(), this.device.getMiotSpecUrl());
        const nameResolver = await MiotNameResolver.create({
          language: this.localizationLanguage,
          urn,
          cacheDir: this.localizationDir,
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
        this.matter.attach(miotDevice, this.device, this.cachedDeviceInfo);
        await this.matter.prepareConnection();
        await this.prepareAccessoryAndStartPolling();
      } else {
        this.logger.warn(`Something went wrong during device creation! Initialization failed, cannot create device!`);
      }
    }
  }


  /*----------========== SETUP SERVICES ==========----------*/

  async prepareAccessoryAndStartPolling() {
    const exposure = this.matter.getExposure();
    const exposeHap = this.matter.exposesHap(exposure);
    let hasRegisteredAccessory = false;

    // first unregister a cached HAP accessory if present and HAP is enabled for this device.
    if (this.restoredCachedAccessory && exposeHap) {
      this.logger.debug('Found cached accessory for this device! Unregistering it first!');
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [this.restoredCachedAccessory]);
      this.restoredCachedAccessory = null;
    }

    if (this.restoredCachedAccessory && !exposeHap) {
      this.logger.info('Removing stale HAP accessory because this robot is configured for Matter.');
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [this.restoredCachedAccessory]);
      this.restoredCachedAccessory = null;
    }

    if (exposeHap) {
      this.device.initDeviceAccessory(this.getAccessoryUuid(), this.matter.getHapAccessoryConfig(exposure), this.api, this.cachedDeviceInfo);
    }

    if (exposeHap && this.device.getAccessoryWrapper() && this.device.getAccessories().length > 0) {
      this.logger.info(`Registering ${this.device.getAccessories().length} accessories!`);
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, this.device.getAccessories());
      hasRegisteredAccessory = true;
    }

    if (exposure.matter) {
      if (await this.matter.registerAccessory()) {
        hasRegisteredAccessory = true;
      }
    } else {
      await this.matter.removeStaleAccessory();
    }

    if (hasRegisteredAccessory && this.deviceEnabled) {
      this.logger.info('Accessory ready. Connecting to the device...');
      this.miotDevice.startPropertyPolling();
    } else if (hasRegisteredAccessory) {
      this.logger.warn('Device disabled, property polling will not be initiated! Please enable the device in the config.');
    }
  }

  /*----------========== PUBLIC ==========----------*/

  getAccessoryUuid() {
    return this.UUID;
  }

  getMatterAccessoryUuid() {
    return this.matter.getAccessoryUuid();
  }

  setRestoredCachedAccessory(accessory) {
    this.restoredCachedAccessory = accessory;
  }

  setRestoredCachedMatterAccessory(accessory) {
    this.matter.setRestoredAccessory(accessory);
  }


  /*----------========== HELPERS ==========----------*/

  _saveDeviceInfo(miotDevice) {
    if (miotDevice) {
      this.cachedDeviceInfo.model = miotDevice.getModel();
      this.cachedDeviceInfo.deviceId = miotDevice.getDeviceId();
      this.cachedDeviceInfo.firmwareRev = miotDevice.getFirmwareRevision();
      const deviceInfo = JSON.stringify(this.cachedDeviceInfo);
      fs.writeFile(this.deviceInfoFile, deviceInfo, 'utf8').then(() => {
        this.logger.debug('Successfully saved device info!');
      }).catch((err) => {
        this.logger.debug(`Could not write device info! Error: ${err}`);
      });
    }
  }

  async _loadDeviceInfo() {
    try {
      const deviceInfo = await fs.readFile(this.deviceInfoFile, 'utf8');
      if (deviceInfo) {
        this.cachedDeviceInfo = JSON.parse(deviceInfo);
        this.logger.debug(`Found cached device information: ${this.cachedDeviceInfo.model}`);
      }
    } catch (err) {
      this.logger.debug('No cached device info found!');
    }
  }

  async _loadCachedMiCloudSession() {
    try {
      const cachedSession = await fs.readFile(this.cachedMiCloudSessionFile, 'utf8');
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
      MiotSpecUtils.saveCachedSpec(miotDevice.getModel(), this.specDir, miotDevice.getMiotSpec(), this.logger);
    }
  }

  async _createDirIfNeeded(dir) {
    try {
      await fs.access(dir)
    } catch (err) {
      this.logger.debug(`Directory ${dir} is missing! Creating!`);
      await fs.mkdir(dir, {
        recursive: true
      });
    }
  }

}


/*----------========== PLATFORM STUFF ==========----------*/
class miotPlatform {
  constructor(log, config, api) {

    this.cachedAccessories = [];
    this.log = log;
    this.api = api;
    this.config = config;
    this.cachedMatterAccessories = [];

    if (this.api) {
      /*
       * When this event is fired, homebridge restored all cached accessories from disk and did call their respective
       * `configureAccessory` method for all of them. Dynamic Platform plugins should only register new accessories
       * after this event was fired, in order to ensure they weren't added to homebridge already.
       * This event can also be used to start discovery of new accessories.
       */
      this.api.on("didFinishLaunching", async () => {
        try {
          await this.initDevices();
        } catch (err) {
          this.log.error(`Failed to initialize devices: ${err.message}`);
        }
      });
    }

  }

  /*
   * This function is invoked when homebridge restores cached accessories from disk at startup.
   * It should be used to setup event handlers for characteristics and update respective values.
   */
  configureAccessory(accessory) {
    this.log.debug(`Found cached accessory ${accessory.displayName}`);
    this.cachedAccessories.push(accessory);
  }

  configureMatterAccessory(accessory) {
    this.log.debug(`Found cached Matter accessory ${accessory.displayName}`);
    this.cachedMatterAccessories.push(accessory);
  }

  // ------------ CUSTOM METHODS ------------

  async initDevices() {
    this.log.info('Initializing devices');

    await this.quarantineStaleExternalMatterStorage();

    // read from config.devices
    if (this.config.devices && Array.isArray(this.config.devices)) {
      for (let deviceConfig of this.config.devices) {
        if (!deviceConfig) continue;
        const missing = getMissingDeviceInfo(deviceConfig);
        if (missing.length > 0) {
          this.log.error(`Skipping the device ${deviceConfig.name || '(no name)'}: ${missing.map(key => `'${key}'`).join(' and ')} ${missing.length > 1 ? 'are' : 'is'} required but not defined. Please check your device config!`);
          continue;
        }
        // one broken device must not stop the setup of the others
        try {
          this.initDevice(deviceConfig);
        } catch (err) {
          this.log.error(`Failed to create the device ${deviceConfig.name}: ${err.message}`);
        }
      }
    } else if (this.config.devices) {
      this.log.info(`The devices property is not of type array. Cannot initialize. Type: ${typeof this.config.devices}`);
    }

    if (!this.config.devices && !this.config.fans) {
      this.log.info('-------------------------------------------');
      this.log.info('No device configuration found');
      this.log.info('Missing devices in your platform config');
      this.log.info('-------------------------------------------');
    }

    // remove all accessories which are still left over
    this.removeAccessories();
    await this.removeMatterAccessories();

  }

  initDevice(deviceConfig) {
    const newDevCtrl = new miotDeviceController(
      this.log,
      deviceConfig,
      this.config.micloud,
      this.config.nameLanguage,
      this.api,
    );
    const restoredAccessory = this.cachedAccessories.find(accessory => accessory.UUID === newDevCtrl.getAccessoryUuid());
    const restoredMatterAccessoryIndex = this.cachedMatterAccessories.findIndex(accessory => accessory.UUID === newDevCtrl.getMatterAccessoryUuid());
    const restoredMatterAccessory = restoredMatterAccessoryIndex > -1 ? this.cachedMatterAccessories[restoredMatterAccessoryIndex] : null;
    if (restoredAccessory) {
      newDevCtrl.setRestoredCachedAccessory(restoredAccessory);
      this.cachedAccessories = this.cachedAccessories.filter(item => item !== restoredAccessory); // remove the cached accessory from the list since the controller will remove it later.
    }
    if (restoredMatterAccessory) {
      newDevCtrl.setRestoredCachedMatterAccessory(restoredMatterAccessory);
      this.cachedMatterAccessories.splice(restoredMatterAccessoryIndex, 1);
    }
    newDevCtrl.setupController().catch((err) => {
      this.log.error(`Failed to setup device ${deviceConfig.name}: ${err.message}`);
    }); // begin the controller setup
  }

  removeAccessories() {
    if (this.cachedAccessories && this.cachedAccessories.length > 0) {
      // we don't have any special identifiers, we just remove all our accessories
      this.log.debug('Removing all cached accessories');
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, this.cachedAccessories);
      this.cachedAccessories = []; // clear out the array
    } else {
      this.log.debug('No accessories to remove!');
    }
  }

  removeAccessory(accessory) {
    this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
    this.cachedAccessories = this.cachedAccessories.filter(item => item !== accessory);
  }

  async removeMatterAccessories() {
    if (!this.cachedMatterAccessories || this.cachedMatterAccessories.length === 0) {
      this.log.debug('No Matter accessories to remove!');
      return;
    }

    if (!isMatterReady(this.api)) {
      this.log.warn(`Cannot remove ${this.cachedMatterAccessories.length} stale Matter accessor${this.cachedMatterAccessories.length === 1 ? 'y' : 'ies'} because Homebridge Matter is unavailable.`);
      return;
    }

    const accessories = this.cachedMatterAccessories;
    const names = accessories.map(accessory => `${accessory.displayName || 'Unnamed Matter accessory'} (${accessory.UUID})`).join(', ');
    this.log.info(`Removing ${accessories.length} stale Matter accessor${accessories.length === 1 ? 'y' : 'ies'} no longer present in config: ${names}`);
    try {
      await this.api.matter.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, accessories);
    } finally {
      this.cachedMatterAccessories = [];
    }
  }

  async quarantineStaleExternalMatterStorage() {
    if (!isMatterReady(this.api) || !this.api?.user?.storagePath || !Array.isArray(this.config.devices)) {
      return;
    }

    const expectedMatterUuids = new Set(this.config.devices
      .filter(device => device)
      .filter(device => getMatterMode(device) !== MATTER_MODE_HAP)
      .filter(device => device.ip && device.token)
      .map(device => {
        const uuidSeed = getUuidSeed(device);
        return Homebridge.hap.uuid.generate(uuidSeed + ':matter');
      }));

    await MatterStorage.quarantineStaleExternalMatterStorage({
      storagePath: this.api.user.storagePath(),
      expectedMatterUuids,
      pluginName: PLUGIN_NAME,
      log: this.log
    });
  }

}

module.exports.getUuidSeed = getUuidSeed;
module.exports.miotPlatform = miotPlatform;
