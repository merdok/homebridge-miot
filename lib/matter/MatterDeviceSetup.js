const DevTypes = require('../constants/DevTypes.js');
const {
  MATTER_MODE_AUTO,
  MATTER_MODE_HAP,
  MATTER_MODE_BOTH,
  MATTER_CONNECTION_AUTO,
  MATTER_CONNECTION_CLOUD,
  getMatterMode,
  getMatterConnection,
  looksLikeRobotCleaner,
  canUseMatterTransport,
  isMatterReady,
  getAccessoryExposure
} = require('./MatterExposure.js');

// Everything one configured device needs for Matter: choosing its connection, deciding whether
// it is exposed through HomeKit, Matter or both, and registering, reattaching or removing its
// Matter accessory. The device controller in index.js only calls this api.
//
// Usage:
//   const matter = new MatterDeviceSetup({ config, api, logger, uuid, roomCacheFile, pluginName, platformName });
//   miotDevice.setConnection(matter.getConnection());   // before the device starts
//   matter.setRestoredAccessory(cachedMatterAccessory);
//   ... once the device is created:
//   matter.attach(miotDevice, device, cachedDeviceInfo);
//   await matter.prepareConnection();
//   const exposure = matter.getExposure();          // { hap, matter, homeKitDockSwitch }
//   const hapConfig = matter.getHapAccessoryConfig(exposure);
//   exposure.matter ? await matter.registerAccessory() : await matter.removeStaleAccessory();
class MatterDeviceSetup {
  constructor({ config = {}, api, logger, uuid, roomCacheFile, pluginName, platformName }) {
    this.config = config;
    this.api = api;
    this.logger = logger;
    this.uuid = uuid;
    this.roomCacheFile = roomCacheFile;
    this.pluginName = pluginName;
    this.platformName = platformName;

    this.mode = getMatterMode(config, logger);
    this.connection = getMatterConnection(config, logger);

    this.restoredAccessory = null;
    this.miotDevice = null;
    this.device = null;
    this.cachedDeviceInfo = {};

    // whether the local connection works, set by prepareConnection() (null = not tried)
    this.localReady = null;
    this.localError = null;
    this.fallbackWarningShown = false;
    this.connectionLogged = false;
  }


  /*----------========== SETUP ==========----------*/

  // The connection to set before the device starts. "matterConnection: cloud" uses the MiCloud.
  // "local" tries the local network first and stays local when it works; when it does not, the
  // device is connected the usual way (the MiCloud for a model that requires it), as before.
  // null lets the device decide; for a Matter robot "auto" is set by prepareConnection().
  getConnection() {
    if (this.mode === MATTER_MODE_HAP || this.connection === MATTER_CONNECTION_AUTO) {
      return null;
    }
    return this.connection === MATTER_CONNECTION_CLOUD ? MATTER_CONNECTION_CLOUD : MATTER_CONNECTION_AUTO;
  }

  getAccessoryUuid() {
    return this.uuid;
  }

  setRestoredAccessory(accessory) {
    this.restoredAccessory = accessory;
  }

  attach(miotDevice, device, cachedDeviceInfo = {}) {
    this.miotDevice = miotDevice;
    this.device = device;
    this.cachedDeviceInfo = cachedDeviceInfo;
  }

  // A robot that uses Matter first tries the local connection and stays local when it works.
  async prepareConnection() {
    await this._prepareRobotCleanerConnection();
    this._logRobotCleanerConnection();
  }


  /*----------========== EXPOSURE ==========----------*/

  getExposure() {
    const deviceType = this.device ? this.device.getType() : null;
    if (deviceType !== DevTypes.ROBOT_CLEANER) {
      return { ...getAccessoryExposure(deviceType, MATTER_MODE_HAP, false, false), homeKitDockSwitch: false };
    }

    const matterReady = this._isMatterReady();
    const usesMiCloud = this._shouldUseMiCloudForRobotCleaner();
    const localReady = this.localReady !== false;
    const exposure = getAccessoryExposure(deviceType, this.mode, matterReady, usesMiCloud, localReady, this.connection);

    if (this.mode !== MATTER_MODE_HAP && !exposure.matter) {
      this._warnIfMatterUnavailable(matterReady, usesMiCloud, localReady);
    }

    return {
      ...exposure,
      // a robot exposed through Matter can additionally get a HomeKit switch to dock it
      homeKitDockSwitch: exposure.matter && this.config.matterHomeKitDockSwitch === true
    };
  }

  // Whether a HomeKit accessory is created at all.
  exposesHap(exposure) {
    return exposure.hap || exposure.homeKitDockSwitch;
  }

  // The config for the HomeKit accessory, telling it when it is only the dock switch.
  getHapAccessoryConfig(exposure) {
    if (!exposure.homeKitDockSwitch) {
      return this.config;
    }
    return {
      ...this.config,
      _matterHomeKitDockSwitchEnabled: true,
      _matterHomeKitDockSwitchOnly: !exposure.hap
    };
  }


  /*----------========== ACCESSORY ==========----------*/

  // Builds the Matter accessory and registers it, or reattaches the restored one.
  // Returns true when the device is exposed through Matter. A failure only disables Matter for
  // this device, so it cannot stop the HomeKit accessory or the property polling.
  async registerAccessory() {
    try {
      await this.device.initDeviceMatterAccessory(this.uuid, this.config, this.api, this.cachedDeviceInfo, this.restoredAccessory, {
        roomCacheFile: this.roomCacheFile
      });
      const matterWrapper = this.device.getMatterAccessoryWrapper();
      const matterAccessory = matterWrapper ? matterWrapper.getMatterAccessory() : null;
      if (!matterAccessory) {
        this.logger.warn('Matter robot accessory could not be built. The robot will not be exposed through Matter.');
        return false;
      }
      if (this.restoredAccessory) {
        this.logger.info('Reattached cached Matter robot accessory.');
      } else {
        this.logger.info('Registering Matter robot accessory!');
        await this.api.matter.registerPlatformAccessories(this.pluginName, this.platformName, [matterAccessory]);
      }
      return true;
    } catch (err) {
      this.logger.warn(`Failed to set up the Matter robot accessory: ${err.message}. The robot will not be exposed through Matter.`);
      return false;
    }
  }

  // Removes the restored Matter accessory when the device is no longer exposed through Matter.
  async removeStaleAccessory() {
    if (!this.restoredAccessory || !this.api.matter) {
      return;
    }
    this.logger.info('Removing stale Matter accessory because this robot is configured for HAP or Matter is disabled.');
    await this.api.matter.unregisterPlatformAccessories(this.pluginName, this.platformName, [this.restoredAccessory]);
    this.restoredAccessory = null;
  }


  /*----------========== HELPERS ==========----------*/

  async _prepareRobotCleanerConnection() {
    if (!this._isRobotCleanerCandidate() || !this._isMatterReady() || this.mode === MATTER_MODE_HAP) {
      return;
    }

    if (this.connection === MATTER_CONNECTION_CLOUD) {
      this.logger.info('Homebridge Matter is enabled for this robot. Using the selected MiCloud connection.');
      return;
    }

    this.logger.info('Homebridge Matter is enabled for this robot. Trying local MIOT before MiCloud.');
    try {
      this.miotDevice.setConnection(MATTER_CONNECTION_AUTO); // local first, stays local when it works
      await this.miotDevice.connect();
      await this.device.detectLocalCapabilities?.();
      this.localReady = true;
      this.localError = null;
      this.logger.info('Local MIOT connection succeeded. Matter robot control will stay local.');
    } catch (err) {
      this.localReady = false;
      this.localError = err && err.message ? err.message : String(err);
      this.logger.debug(`Local MIOT setup for Matter failed: ${this.localError}`);
    }
  }

  _logRobotCleanerConnection() {
    if (!this._isRobotCleanerCandidate() || !this.miotDevice || this.connectionLogged) {
      return;
    }

    this.connectionLogged = true;
    if (this.localReady === true) {
      this.logger.info('Robot cleaner is connected through local MIOT for Homebridge Matter.');
    } else if (this.localReady === false && this._shouldUseMiCloudForRobotCleaner()) {
      this.logger.info('Robot cleaner local MIOT setup failed. Using MiCloud for Homebridge Matter.');
    } else if (this._shouldUseMiCloudForRobotCleaner()) {
      this.logger.info('Robot cleaner is connected through MiCloud for Homebridge Matter.');
    } else {
      this.logger.info('Robot cleaner will use local MIOT. If local connection fails, select Auto or Cloud and configure MiCloud.');
    }
  }

  _warnIfMatterUnavailable(matterReady, usesMiCloud, localReady) {
    if (matterReady && canUseMatterTransport(this.connection, usesMiCloud, localReady)) {
      return;
    }

    if (!matterReady) {
      if (this.mode !== MATTER_MODE_AUTO) {
        this._warnMatterFallback(`Matter mode "${this.mode}" requested, but Homebridge Matter is unavailable or disabled. Falling back to the HAP robot switch.`);
      }
      return;
    }

    if (this.connection === MATTER_CONNECTION_CLOUD) {
      this._warnMatterFallback('Matter Cloud connection requested, but MiCloud is unavailable. Falling back to the HAP robot switch.');
    } else if (!localReady) {
      const reason = this.localError ? ` (${this.localError})` : '';
      const fallback = usesMiCloud ? 'HAP/MiCloud' : 'the HAP robot switch';
      this._warnMatterFallback(`Local MIOT setup failed${reason}, and no MiCloud fallback is available. ${this.mode === MATTER_MODE_BOTH ? 'Only ' : ''}${fallback} will be used.`);
    }
  }

  _warnMatterFallback(message) {
    if (!this.fallbackWarningShown) {
      this.logger.warn(message);
      this.fallbackWarningShown = true;
    }
  }

  _isMatterReady() {
    return isMatterReady(this.api);
  }

  _shouldUseMiCloudForRobotCleaner() {
    return this._isRobotCleanerCandidate() && this.miotDevice && this.miotDevice.shouldUseMiCloud();
  }

  _isRobotCleanerCandidate() {
    return (this.device && this.device.getType() === DevTypes.ROBOT_CLEANER) || looksLikeRobotCleaner(this.config.model || this.cachedDeviceInfo.model);
  }
}

module.exports = MatterDeviceSetup;
