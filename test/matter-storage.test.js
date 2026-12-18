const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { getExternalMatterStorageId, quarantineStaleExternalMatterStorage } = require('../lib/matter/MatterStorage.js');

// Only stale Matter storage of homebridge-miot robots is moved aside. Storage of other plugins
// and of robots that are still configured is left alone.

async function makeStorage(t, accessoriesByUuid) {
  const storagePath = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-matter-storage-'));
  t.after(() => fs.rm(storagePath, { recursive: true, force: true }));
  for (const [uuid, accessories] of Object.entries(accessoriesByUuid)) {
    const dir = path.join(storagePath, 'matter', getExternalMatterStorageId(uuid));
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'accessories.json'), JSON.stringify(accessories));
  }
  return storagePath;
}

const miotRobot = uuid => [{ UUID: uuid, plugin: 'homebridge-miot', displayName: 'Robot', context: { plugin: 'homebridge-miot', deviceType: 'RobotCleaner' } }];
const exists = file => fs.access(file).then(() => true, () => false);
const storageDir = (storagePath, uuid) => path.join(storagePath, 'matter', getExternalMatterStorageId(uuid));

async function run(storagePath, expectedUuids) {
  const messages = [];
  const log = { info: msg => messages.push(msg), warn: msg => messages.push(msg) };
  await quarantineStaleExternalMatterStorage({ storagePath, expectedMatterUuids: new Set(expectedUuids), pluginName: 'homebridge-miot', log });
  return messages;
}

test('a removed miot robot is quarantined, a configured one is kept', async t => {
  const storagePath = await makeStorage(t, { 'uuid-kept': miotRobot('uuid-kept'), 'uuid-removed': miotRobot('uuid-removed') });
  const messages = await run(storagePath, ['uuid-kept']);
  assert.equal(await exists(storageDir(storagePath, 'uuid-kept')), true);
  assert.equal(await exists(storageDir(storagePath, 'uuid-removed')), false);
  assert.equal((await fs.readdir(path.join(storagePath, '.miot_matter_stale'))).length, 1);
  assert.match(messages.join('\n'), /The stored MIOT robot \(Robot\) is no longer present in config\./);
});

test('Matter storage of another plugin is never touched', async t => {
  const foreign = [{ UUID: 'uuid-foreign', plugin: 'homebridge-other', context: { plugin: 'homebridge-other', deviceType: 'RobotCleaner' } }];
  const otherType = [{ UUID: 'uuid-light', plugin: 'homebridge-miot', context: { plugin: 'homebridge-miot', deviceType: 'Light' } }];
  const storagePath = await makeStorage(t, { 'uuid-foreign': foreign, 'uuid-light': otherType });
  const messages = await run(storagePath, []);
  assert.equal(await exists(storageDir(storagePath, 'uuid-foreign')), true);
  assert.equal(await exists(storageDir(storagePath, 'uuid-light')), true);
  assert.deepEqual(messages, []);
});

test('no Matter storage directory is not an error', async t => {
  const storagePath = await makeStorage(t, {});
  assert.deepEqual(await run(storagePath, ['uuid-kept']), []);
});
