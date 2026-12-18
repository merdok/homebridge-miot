const DeviceConfig = require('./lib/platform/DeviceConfig.js');
const MiotDeviceController = require('./lib/platform/MiotDeviceController.js');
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

module.exports = function(homebridge) {
  Homebridge = homebridge;
  homebridge.registerPlatform(PLUGIN_NAME, PLATFORM_NAME, miotPlatform, true);
};


// Binds one device to Homebridge. The device itself is set up by a MiotDeviceController, which
// does not know Homebridge. This class adds the Homebridge part: the accessory UUIDs and the
// cached accessories, registering the HomeKit and Matter accessories when the device is ready,
// starting the polling, and stopping the device when Homebridge shuts down.
class HomebridgeDeviceBinding {
  constructor(log, config, globalMiCloudConfig, globalNameLanguage, api) {
    this.config = config;
    this.api = api;

    // ip and token are checked by the platform before a binding is created
    const deviceConfig = new DeviceConfig(config, {
      storagePath: api.user.storagePath(),
      globalMiCloudConfig,
      globalNameLanguage
    });
    this.controller = new MiotDeviceController(deviceConfig, { log });
    this.logger = this.controller.getLogger();

    const uuidSeed = getUuidSeed(config);
    this.UUID = Homebridge.hap.uuid.generate(uuidSeed);
    this.restoredCachedAccessory = null;

    // Matter: the connection choice can force the MiCloud connection on or off
    this.matter = new MatterDeviceSetup({
      config,
      api,
      logger: this.logger,
      uuid: Homebridge.hap.uuid.generate(uuidSeed + ':matter'),
      roomCacheFile: deviceConfig.getPrefsDir() + 'matter_rooms_' + deviceConfig.getFileId() + '.json',
      pluginName: PLUGIN_NAME,
      platformName: PLATFORM_NAME
    });
    this.controller.setDeviceMiCloudConfig(this.matter.adjustMiCloudConfig(config.micloud));

    this.controller.on(MiotDeviceController.DEVICE_READY, device => this._exposeDevice(device));
    if (typeof api.on === 'function') {
      // stop polling and ask the device to stop pushing to us (best effort)
      api.on('shutdown', () => this.controller.stop());
    }
  }

  start() {
    return this.controller.start();
  }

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

  // Registers the accessories of the ready device, then starts the polling.
  async _exposeDevice(device) {
    const cachedDeviceInfo = this.controller.getCachedDeviceInfo();
    this.matter.attach(this.controller.getMiotDevice(), device, cachedDeviceInfo);
    await this.matter.prepareConnection();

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
      device.initDeviceAccessory(this.getAccessoryUuid(), this.matter.getHapAccessoryConfig(exposure), this.api, cachedDeviceInfo);
    }

    if (exposeHap && device.getAccessoryWrapper() && device.getAccessories().length > 0) {
      this.logger.info(`Registering ${device.getAccessories().length} accessories!`);
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, device.getAccessories());
      hasRegisteredAccessory = true;
    }

    if (exposure.matter) {
      if (await this.matter.registerAccessory()) {
        hasRegisteredAccessory = true;
      }
    } else {
      await this.matter.removeStaleAccessory();
    }

    if (hasRegisteredAccessory && this.controller.isEnabled()) {
      this.logger.info('Accessory ready. Connecting to the device...');
      this.controller.startPolling();
    } else if (hasRegisteredAccessory) {
      this.logger.warn('Device disabled, property polling will not be initiated! Please enable the device in the config.');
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
        const missing = DeviceConfig.getMissingInfo(deviceConfig);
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
    const deviceBinding = new HomebridgeDeviceBinding(
      this.log,
      deviceConfig,
      this.config.micloud,
      this.config.nameLanguage,
      this.api,
    );
    const restoredAccessory = this.cachedAccessories.find(accessory => accessory.UUID === deviceBinding.getAccessoryUuid());
    const restoredMatterAccessoryIndex = this.cachedMatterAccessories.findIndex(accessory => accessory.UUID === deviceBinding.getMatterAccessoryUuid());
    const restoredMatterAccessory = restoredMatterAccessoryIndex > -1 ? this.cachedMatterAccessories[restoredMatterAccessoryIndex] : null;
    if (restoredAccessory) {
      deviceBinding.setRestoredCachedAccessory(restoredAccessory);
      this.cachedAccessories = this.cachedAccessories.filter(item => item !== restoredAccessory); // remove the cached accessory from the list since the controller will remove it later.
    }
    if (restoredMatterAccessory) {
      deviceBinding.setRestoredCachedMatterAccessory(restoredMatterAccessory);
      this.cachedMatterAccessories.splice(restoredMatterAccessoryIndex, 1);
    }
    deviceBinding.start().catch((err) => {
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
