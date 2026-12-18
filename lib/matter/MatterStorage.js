const fs = require('fs').promises;
const path = require('path');
const { createHash } = require('crypto');
const DevTypes = require('../constants/DevTypes.js');

// Homebridge keeps the pairing data of each Matter accessory in <storagePath>/matter/<storageId>.
// When a robot is removed from the config, or Homebridge lost its accessory cache, that old
// storage would make the robot come back with stale pairing data. It is moved aside into
// <storagePath>/.miot_matter_stale, so the robot is published again with fresh credentials.

const QUARANTINE_DIR = '.miot_matter_stale';

// The directory name Homebridge uses for the Matter storage of an accessory.
function getExternalMatterStorageId(accessoryUuid) {
  return createHash('sha1').update(accessoryUuid).digest('hex').slice(0, 12).toUpperCase();
}

// expectedMatterUuids: the Matter accessory UUIDs of the devices in the config that use Matter.
async function quarantineStaleExternalMatterStorage({ storagePath, expectedMatterUuids, pluginName, log }) {
  const expectedStorageIds = new Map(Array.from(expectedMatterUuids, uuid => [getExternalMatterStorageId(uuid), uuid]));

  const matterStoragePath = path.join(storagePath, 'matter');
  let entries;
  try {
    entries = await fs.readdir(matterStoragePath, { withFileTypes: true });
  } catch (err) {
    if (err.code !== 'ENOENT') {
      log.warn(`Could not inspect Matter accessory storage for stale MIOT robots: ${err.message}`);
    }
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    const externalStoragePath = path.join(matterStoragePath, entry.name);
    const cacheFile = path.join(externalStoragePath, 'accessories.json');
    const expectedUuid = expectedStorageIds.get(entry.name.toUpperCase());
    let cachedAccessories;
    try {
      cachedAccessories = JSON.parse(await fs.readFile(cacheFile, 'utf8'));
    } catch (err) {
      if (expectedUuid) {
        await quarantineExternalMatterStorage(
          storagePath,
          externalStoragePath,
          entry.name,
          'Homebridge removed its Matter accessory cache. The robot will be published again with fresh pairing credentials.',
          log
        );
      }
      continue;
    }

    const expectedAccessoryIsMissing = expectedUuid && (!Array.isArray(cachedAccessories) ||
      !cachedAccessories.some(accessory => (accessory.uuid || accessory.UUID) === expectedUuid));
    if (expectedAccessoryIsMissing) {
      await quarantineExternalMatterStorage(
        storagePath,
        externalStoragePath,
        entry.name,
        'Homebridge removed this configured Matter robot. It will be published again with fresh pairing credentials.',
        log
      );
      continue;
    }

    if (!Array.isArray(cachedAccessories) || cachedAccessories.length === 0) {
      continue;
    }
    const belongsToMiot = cachedAccessories.every(accessory =>
      accessory.plugin === pluginName &&
      accessory.context?.plugin === pluginName &&
      accessory.context?.deviceType === DevTypes.ROBOT_CLEANER);
    const isStale = cachedAccessories.every(accessory => !expectedMatterUuids.has(accessory.uuid || accessory.UUID));
    if (!belongsToMiot || !isStale) {
      continue;
    }

    const names = cachedAccessories.map(accessory => accessory.displayName || accessory.uuid).join(', ');
    await quarantineExternalMatterStorage(storagePath, externalStoragePath, entry.name, `The stored MIOT robot (${names}) is no longer present in config.`, log);
  }
}

async function quarantineExternalMatterStorage(storagePath, externalStoragePath, storageId, reason, log) {
  const quarantineRoot = path.join(storagePath, QUARANTINE_DIR);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const quarantinePath = path.join(quarantineRoot, `${storageId}-${timestamp}`);
  try {
    await fs.mkdir(quarantineRoot, { recursive: true });
    await fs.rename(externalStoragePath, quarantinePath);
    log.info(`${reason} Quarantined its old external Matter storage at ${quarantinePath}.`);
  } catch (err) {
    log.warn(`Could not quarantine stale external Matter robot storage ${externalStoragePath}: ${err.message}`);
  }
}

module.exports = {
  getExternalMatterStorageId,
  quarantineStaleExternalMatterStorage
};
