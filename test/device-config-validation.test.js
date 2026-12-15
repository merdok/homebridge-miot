const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const plugin = require('../index.js');

// A device without ip or token used to crash the device loop (on an undefined
// CLASS_LOG_PREFIX in the error handler), so every device after it was never set up.

function createPlatform(storagePath, devices) {
  plugin({
    hap: { Service: {}, Characteristic: {}, uuid: { generate: value => crypto.createHash('sha1').update(value).digest('hex') } },
    platformAccessory: class {},
    registerPlatform() {}
  });
  const errors = [];
  const log = { debug() {}, info() {}, warn() {}, error: message => errors.push(String(message)) };
  const api = { on() {}, user: { storagePath: () => storagePath }, isMatterAvailable: () => false, isMatterEnabled: () => false };
  const platform = new plugin.miotPlatform(log, { devices }, api);
  // record which devices get set up, without connecting to them
  const created = [];
  platform.initDevice = deviceConfig => {
    if (deviceConfig.throws) throw new Error('boom');
    created.push(deviceConfig.name);
  };
  return { platform, created, errors };
}

async function withStorage(t) {
  const storagePath = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-device-config-test-'));
  t.after(() => fs.rm(storagePath, { recursive: true, force: true }));
  return storagePath;
}

test('a device without ip or token is skipped with an error, and the devices after it are still set up', async t => {
  const { platform, created, errors } = createPlatform(await withStorage(t), [
    { name: 'Fan', ip: '192.0.2.1', token: 'a'.repeat(32) },
    { name: 'New purifier', ip: '192.0.2.2' },
    { name: 'No ip', token: 'b'.repeat(32) },
    { name: 'Nothing' },
    { name: 'Heater', ip: '192.0.2.3', token: 'c'.repeat(32) }
  ]);
  await platform.initDevices();
  assert.deepEqual(created, ['Fan', 'Heater']);
  assert.deepEqual(errors, [
    "Skipping the device New purifier: 'token' is required but not defined. Please check your device config!",
    "Skipping the device No ip: 'ip' is required but not defined. Please check your device config!",
    "Skipping the device Nothing: 'ip' and 'token' are required but not defined. Please check your device config!"
  ]);
});

test('a device that fails to be created does not stop the others', async t => {
  const { platform, created, errors } = createPlatform(await withStorage(t), [
    { name: 'Broken', ip: '192.0.2.1', token: 'a'.repeat(32), throws: true },
    { name: 'Fan', ip: '192.0.2.2', token: 'b'.repeat(32) }
  ]);
  await platform.initDevices();
  assert.deepEqual(created, ['Fan']);
  assert.deepEqual(errors, ['Failed to create the device Broken: boom']);
});

test('the left-over cached accessories are still cleaned up after a skipped device', async t => {
  const { platform } = createPlatform(await withStorage(t), [{ name: 'New purifier', ip: '192.0.2.2' }]);
  let cleanedUp = false;
  platform.removeAccessories = () => { cleanedUp = true; };
  platform.removeMatterAccessories = async () => {};
  await platform.initDevices();
  assert.equal(cleanedUp, true);
});
