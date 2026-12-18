const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const DeviceFactory = require('../lib/factories/DeviceFactory.js');
const DevTypes = require('../lib/constants/DevTypes.js');
const Events = require('../lib/constants/Events.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const { MiotNameResolver } = require('../lib/utils/MiotNameResolver.js');
const plugin = require('../index.js');

// The device controller in index.js hands the Matter part of a device to MatterDeviceSetup.
// These tests run the real platform and controller with a fake robot and a fake Homebridge
// Matter api, and check what ends up registered with Homebridge.

const uuid = value => crypto.createHash('sha1').update(value).digest('hex');

async function runController(t, deviceConfig, { restoredMatterAccessory = null } = {}) {
  const storagePath = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-matter-controller-'));
  t.after(() => fs.rm(storagePath, { recursive: true, force: true }));

  const seen = { hapConfigs: [], hapRegistered: [], matterRegistered: [], matterUnregistered: [], matterInit: [], miCloudConfigs: [] };
  const matterAccessory = { UUID: 'built-matter-accessory' };
  const fakeDevice = {
    async initDevice() {},
    getMiotSpec: () => ({ type: 'urn:miot-spec-v2:device:vacuum:0000A006:dreame-p2009:1' }),
    getMiotSpecUrl: () => null,
    setHomeKitNameResolver() {},
    getType: () => DevTypes.ROBOT_CLEANER,
    getDeviceName: () => 'Robot',
    async detectLocalCapabilities() {},
    initDeviceAccessory(accessoryUuid, config) { seen.hapConfigs.push(config); },
    getAccessoryWrapper: () => ({}),
    getAccessories: () => [{ UUID: 'hap-accessory' }],
    async initDeviceMatterAccessory(...args) { seen.matterInit.push(args); },
    getMatterAccessoryWrapper: () => ({ getMatterAccessory: () => matterAccessory })
  };
  t.mock.method(DeviceFactory, 'createDevice', async () => fakeDevice);
  t.mock.method(MiotNameResolver, 'create', async () => new MiotNameResolver());
  t.mock.method(MiotDevice.prototype, 'identify', function () { this.emit(Events.MIOT_DEVICE_IDENTIFIED, this); });
  t.mock.method(MiotDevice.prototype, 'tryLocalConnection', async () => true);
  t.mock.method(MiotDevice.prototype, 'forceLocalConnection', () => {});
  t.mock.method(MiotDevice.prototype, 'shouldUseMiCloud', () => deviceConfig.matterConnection === 'cloud');
  const originalSetMiCloudConfig = MiotDevice.prototype.setMiCloudConfig;
  t.mock.method(MiotDevice.prototype, 'setMiCloudConfig', function (config) {
    seen.miCloudConfigs.push(config);
    return originalSetMiCloudConfig.call(this, config);
  });
  let pollingStarted;
  const polling = new Promise(resolve => { pollingStarted = resolve; });
  t.mock.method(MiotDevice.prototype, 'startPropertyPolling', () => pollingStarted('polling'));

  plugin({ hap: { Service: {}, Characteristic: {}, uuid: { generate: uuid } }, platformAccessory: class {}, registerPlatform() {} });
  const warnings = [];
  const log = {
    debug() {},
    info() {},
    warn: msg => {
      warnings.push(String(msg));
      if (String(msg).includes('Device disabled')) pollingStarted('disabled');
    },
    error: msg => warnings.push(String(msg))
  };
  const apiListeners = {};
  const api = {
    on: (event, listener) => { apiListeners[event] = listener; },
    user: { storagePath: () => storagePath },
    registerPlatformAccessories: (p, pl, accessories) => seen.hapRegistered.push(...accessories),
    unregisterPlatformAccessories() {},
    isMatterAvailable: () => true,
    isMatterEnabled: () => true,
    matter: {
      deviceTypes: { RoboticVacuumCleaner: {} },
      registerPlatformAccessories: async (p, pl, accessories) => seen.matterRegistered.push(...accessories),
      unregisterPlatformAccessories: async (p, pl, accessories) => seen.matterUnregistered.push(...accessories),
      updateAccessoryState: async () => {}
    }
  };

  const config = { name: 'Robot', ip: '192.0.2.20', token: 'a'.repeat(32), model: 'dreame.vacuum.p2009', prefsDir: storagePath, ...deviceConfig };
  const platform = new plugin.miotPlatform(log, { devices: [config] }, api);
  if (restoredMatterAccessory) {
    restoredMatterAccessory.UUID = uuid(config.token + config.ip + 'miot' + ':matter');
    platform.configureMatterAccessory(restoredMatterAccessory);
  }
  platform.initDevice(config);

  // the device is only polled once an accessory is registered; a timeout means nothing was
  let timer;
  const outcome = await Promise.race([polling, new Promise(resolve => { timer = setTimeout(() => resolve('timeout'), 2000); })]);
  clearTimeout(timer);
  return { outcome, seen, warnings, matterAccessory, storagePath, apiListeners };
}

test('a robot in Matter mode gets only a Matter accessory and is polled', async t => {
  const { outcome, seen, warnings, matterAccessory, storagePath } = await runController(t, { matterMode: 'matter' });
  assert.equal(outcome, 'polling');
  assert.deepEqual(seen.matterRegistered, [matterAccessory]);
  assert.deepEqual(seen.hapConfigs, [], 'no HomeKit accessory');
  assert.deepEqual(seen.hapRegistered, []);
  assert.equal(seen.matterInit[0][5].roomCacheFile, path.join(storagePath, 'matter_rooms_1920220_' + 'a'.repeat(32) + '.json'));
  assert.deepEqual(warnings, []);
});

test('the HomeKit dock switch is created next to the Matter accessory', async t => {
  const { outcome, seen } = await runController(t, { matterMode: 'matter', matterHomeKitDockSwitch: true });
  assert.equal(outcome, 'polling');
  assert.equal(seen.hapConfigs.length, 1);
  assert.equal(seen.hapConfigs[0]._matterHomeKitDockSwitchEnabled, true);
  assert.equal(seen.hapConfigs[0]._matterHomeKitDockSwitchOnly, true);
  assert.equal(seen.matterRegistered.length, 1);
});

test('a cached Matter accessory is reattached instead of registered again', async t => {
  const restored = { displayName: 'Robot' };
  const { outcome, seen } = await runController(t, { matterMode: 'matter' }, { restoredMatterAccessory: restored });
  assert.equal(outcome, 'polling');
  assert.equal(seen.matterInit[0][4], restored, 'the cached accessory is passed to the device');
  assert.deepEqual(seen.matterRegistered, []);
});

test('a cached Matter accessory is removed when the robot is switched back to HomeKit', async t => {
  const restored = { displayName: 'Robot' };
  const { outcome, seen } = await runController(t, { matterMode: 'hap' }, { restoredMatterAccessory: restored });
  assert.equal(outcome, 'polling');
  assert.deepEqual(seen.matterUnregistered, [restored]);
  assert.equal(seen.hapRegistered.length, 1);
});

test('the Matter cloud connection forces the MiCloud for the device', async t => {
  const { outcome, seen } = await runController(t, { matterMode: 'matter', matterConnection: 'cloud', micloud: { username: 'u' } });
  assert.equal(outcome, 'polling');
  assert.deepEqual(seen.miCloudConfigs[0].device, { username: 'u', forceMiCloud: true });
});

test('the device is stopped when Homebridge shuts down', async t => {
  const stop = t.mock.method(MiotDevice.prototype, 'stop', () => {});
  const { outcome, apiListeners } = await runController(t, { matterMode: 'hap' });
  assert.equal(outcome, 'polling');
  assert.equal(stop.mock.callCount(), 0);
  apiListeners.shutdown();
  assert.equal(stop.mock.callCount(), 1);
});

test('a disabled device gets its accessory but is not polled', async t => {
  const { outcome, seen, warnings } = await runController(t, { matterMode: 'hap', deviceEnabled: false });
  assert.equal(outcome, 'disabled');
  assert.equal(seen.hapRegistered.length, 1);
  assert.deepEqual(warnings, ['[Robot] Device disabled, property polling will not be initiated! Please enable the device in the config.']);
});
