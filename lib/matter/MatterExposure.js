const DevTypes = require('../constants/DevTypes.js');
const Connection = require('../constants/Connection.js');

// Decides whether a device is exposed through HomeKit (HAP), Matter or both, from the device
// config and what Homebridge supports. Only robot cleaners have a Matter accessory so far.

const MATTER_MODE_AUTO = 'auto';
const MATTER_MODE_HAP = 'hap';
const MATTER_MODE_MATTER = 'matter';
const MATTER_MODE_BOTH = 'both';
const MATTER_MODES = [MATTER_MODE_AUTO, MATTER_MODE_HAP, MATTER_MODE_MATTER, MATTER_MODE_BOTH];
// the matterConnection config values are the connections of the device
const MATTER_CONNECTION_AUTO = Connection.AUTO;
const MATTER_CONNECTION_LOCAL = Connection.LOCAL;
const MATTER_CONNECTION_CLOUD = Connection.CLOUD;
const MATTER_CONNECTIONS = [MATTER_CONNECTION_AUTO, MATTER_CONNECTION_LOCAL, MATTER_CONNECTION_CLOUD];

function getMatterMode(config = {}, logger = null) {
  if (typeof config.matterEnabled === 'boolean') {
    return config.matterEnabled ? MATTER_MODE_MATTER : MATTER_MODE_HAP;
  }

  const mode = config.matterMode || MATTER_MODE_HAP;
  if (MATTER_MODES.includes(mode)) {
    return mode;
  }
  if (logger && logger.warn) {
    logger.warn(`Unknown matterMode "${mode}". Matter will remain disabled.`);
  }
  return MATTER_MODE_HAP;
}

function getMatterConnection(config = {}, logger = null) {
  const connection = config.matterConnection || MATTER_CONNECTION_AUTO;
  if (MATTER_CONNECTIONS.includes(connection)) {
    return connection;
  }
  if (logger && logger.warn) {
    logger.warn(`Unknown matterConnection "${connection}". Falling back to "auto".`);
  }
  return MATTER_CONNECTION_AUTO;
}

function looksLikeRobotCleaner(value = '') {
  value = String(value).toLowerCase();
  return value.includes('vacuum') || value.includes('robot cleaner');
}

function canUseMatterTransport(connection, usesMiCloud, localReady) {
  if (connection === MATTER_CONNECTION_CLOUD) {
    return usesMiCloud;
  }
  if (connection === MATTER_CONNECTION_LOCAL) {
    return localReady;
  }
  return localReady || usesMiCloud;
}

function isMatterReady(api) {
  const matter = api?.matter;
  return !!(
    api?.isMatterAvailable?.() &&
    api?.isMatterEnabled?.() &&
    matter?.deviceTypes?.RoboticVacuumCleaner &&
    ['registerPlatformAccessories', 'unregisterPlatformAccessories', 'updateAccessoryState']
      .every(method => typeof matter[method] === 'function')
  );
}

function getAccessoryExposure(deviceType, matterMode, matterReady, usesMiCloud, localReady = true, connection = MATTER_CONNECTION_AUTO) {
  if (deviceType !== DevTypes.ROBOT_CLEANER || matterMode === MATTER_MODE_HAP) {
    return { hap: true, matter: false };
  }

  const canExposeMatter = matterReady && canUseMatterTransport(connection, usesMiCloud, localReady);
  if (matterMode === MATTER_MODE_BOTH) {
    return { hap: true, matter: canExposeMatter };
  }
  return canExposeMatter ? { hap: false, matter: true } : { hap: true, matter: false };
}

module.exports = {
  MATTER_MODE_AUTO,
  MATTER_MODE_HAP,
  MATTER_MODE_MATTER,
  MATTER_MODE_BOTH,
  MATTER_CONNECTION_AUTO,
  MATTER_CONNECTION_LOCAL,
  MATTER_CONNECTION_CLOUD,
  getMatterMode,
  getMatterConnection,
  looksLikeRobotCleaner,
  canUseMatterTransport,
  isMatterReady,
  getAccessoryExposure
};
