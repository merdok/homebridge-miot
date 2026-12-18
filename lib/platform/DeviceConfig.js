const Constants = require('../constants/Constants.js');
const { resolveConfiguredNameLanguage } = require('../utils/MiotNameResolver.js');

// The config of one device, with its defaults applied and the file locations derived from it.
// It does not depend on Homebridge: storagePath is the directory the plugin stores its files in
// (the Homebridge storage path in the plugin).
class DeviceConfig {
  constructor(config = {}, { storagePath = '', globalMiCloudConfig, globalNameLanguage } = {}) {
    this.config = config || {};
    this.storagePath = storagePath;
    this.globalMiCloudConfig = globalMiCloudConfig;
    this.globalNameLanguage = globalNameLanguage;
  }

  // The config entries a device cannot be created without.
  static getMissingInfo(config = {}) {
    return ['ip', 'token'].filter(key => !config[key]);
  }

  // The device entry as it is in the config.
  getRawConfig() {
    return this.config;
  }

  getName() {
    return this.config.name;
  }

  getIp() {
    return this.config.ip;
  }

  getToken() {
    return this.config.token;
  }

  getDeviceId() {
    return this.config.deviceId;
  }

  getModel() {
    return this.config.model;
  }

  // In milliseconds. Values below 500 are taken as seconds.
  getPollingInterval() {
    let pollingInterval = this.config.pollingInterval || Constants.DEFAULT_POLLING_INTERVAL;
    if (pollingInterval < 500) {
      pollingInterval = pollingInterval * 1000;
    }
    return pollingInterval;
  }

  getPropertyChunkSize() {
    return this.config.propertyChunkSize;
  }

  isEnabled() {
    return this.config.deviceEnabled === undefined || !!this.config.deviceEnabled;
  }

  isCustomAccessory() {
    return !!this.config.customAccessory;
  }

  isDeepDebugLogEnabled() {
    return !!this.config.deepDebugLog;
  }

  isSilentLogEnabled() {
    return !!this.config.silentLog;
  }

  getLocalDiscovery() {
    return this.config.localDiscovery;
  }

  getLocalSubscribe() {
    return this.config.localSubscribe;
  }

  // The language for the generated names, from the device or the global config.
  getNameLanguage() {
    return resolveConfiguredNameLanguage({
      deviceNameLanguage: this.config.nameLanguage,
      globalNameLanguage: this.globalNameLanguage,
      deviceMiCloudConfig: this.config.micloud,
      globalMiCloudConfig: this.globalMiCloudConfig,
    });
  }

  // A new MiCloud config for the device. The device MiCloud config can be replaced, e.g. by the
  // Matter connection setting.
  createMiCloudConfig(deviceMiCloudConfig = this.config.micloud) {
    return {
      global: this.globalMiCloudConfig,
      device: deviceMiCloudConfig,
      cachedSessionFile: this.getMiCloudSessionFile()
    };
  }


  /*----------========== FILES ==========----------*/

  // Always ends with a slash.
  getPrefsDir() {
    const prefsDir = this.config.prefsDir || this.storagePath + '/.xiaomiMiot/';
    return prefsDir.endsWith('/') ? prefsDir : prefsDir + '/';
  }

  getSpecDir() {
    return this.getPrefsDir() + 'spec/';
  }

  getLocalizationDir() {
    return this.getSpecDir() + 'localization/';
  }

  // Identifies the files of this device: <ip without dots>_<token>.
  getFileId() {
    return String(this.getIp()).split('.').join('') + '_' + this.getToken();
  }

  // The cached model, device id and firmware of the device.
  getDeviceInfoFile() {
    return this.getPrefsDir() + 'info_' + this.getFileId();
  }

  // The cached MiCloud session, shared by all devices.
  getMiCloudSessionFile() {
    return this.storagePath + Constants.MICLOUD_SESSION_CACHE_LOCATION;
  }
}

module.exports = DeviceConfig;
