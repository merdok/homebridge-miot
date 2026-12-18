const assert = require('node:assert/strict');
const test = require('node:test');

const Connection = require('../lib/constants/Connection.js');
const MatterDeviceSetup = require('../lib/matter/MatterDeviceSetup.js');

// MatterDeviceSetup holds the Matter part of setting up one configured device: the connection
// choice, the HomeKit/Matter exposure with its fallback warnings, and the Matter accessory.

function makeApi({ ready = true } = {}) {
  const calls = { registered: [], unregistered: [] };
  const api = {
    isMatterAvailable: () => ready,
    isMatterEnabled: () => ready,
    matter: {
      deviceTypes: { RoboticVacuumCleaner: {} },
      registerPlatformAccessories: async (plugin, platform, accessories) => calls.registered.push([plugin, platform, accessories]),
      unregisterPlatformAccessories: async (plugin, platform, accessories) => calls.unregistered.push([plugin, platform, accessories]),
      updateAccessoryState: async () => {}
    }
  };
  return { api, calls };
}

function makeLogger() {
  const lines = { info: [], warn: [], debug: [] };
  return {
    lines,
    info: msg => lines.info.push(msg),
    warn: msg => lines.warn.push(msg),
    debug: msg => lines.debug.push(msg),
    error() {}, deepDebug() {}
  };
}

function makeMiotDevice({ localWorks = true, usesMiCloud = false } = {}) {
  const calls = [];
  return {
    calls,
    setConnection: connection => calls.push(`setConnection:${connection}`),
    connect: async () => {
      calls.push('connect');
      if (!localWorks) throw new Error('timeout');
    },
    shouldUseMiCloud: () => usesMiCloud
  };
}

function makeDevice({ type = 'RobotCleaner', matterAccessory = { UUID: 'matter-uuid' }, initFails = false } = {}) {
  const device = {
    initCalls: [],
    getType: () => type,
    detectLocalCapabilities: async () => { device.detected = true; },
    initDeviceMatterAccessory: async (...args) => {
      device.initCalls.push(args);
      if (initFails) throw new Error('no api');
    },
    getMatterAccessoryWrapper: () => (matterAccessory ? { getMatterAccessory: () => matterAccessory } : null)
  };
  return device;
}

function makeSetup({ config = { matterMode: 'matter' }, ready = true, miot = {}, device = {} } = {}) {
  const { api, calls } = makeApi({ ready });
  const logger = makeLogger();
  const setup = new MatterDeviceSetup({
    config, api, logger, uuid: 'matter-uuid', roomCacheFile: '/prefs/matter_rooms.json', pluginName: 'homebridge-miot', platformName: 'miot'
  });
  const miotDevice = makeMiotDevice(miot);
  const dev = makeDevice(device);
  setup.attach(miotDevice, dev, { model: 'dreame.vacuum.p2009' });
  return { setup, api, calls, logger, miotDevice, device: dev };
}

const HAP_ONLY = { hap: true, matter: false, homeKitDockSwitch: false };
const MATTER_ONLY = { hap: false, matter: true, homeKitDockSwitch: false };

test('the Matter connection setting chooses the connection of the device before it starts', () => {
  const connection = config => new MatterDeviceSetup({ config, logger: makeLogger() }).getConnection();
  assert.equal(connection({}), null, 'HAP only: the device decides');
  assert.equal(connection({ matterMode: 'matter' }), null, 'auto: decided once the device is known');
  assert.equal(connection({ matterMode: 'hap', matterConnection: 'cloud' }), null, 'no Matter: the connection setting is ignored');
  assert.equal(connection({ matterMode: 'matter', matterConnection: 'local' }), Connection.AUTO, 'local first, the usual way when it fails');
  assert.equal(connection({ matterMode: 'both', matterConnection: 'cloud' }), Connection.CLOUD);
});

test('a device without a Matter accessory is exposed through HomeKit only and is not touched', async () => {
  const { setup, miotDevice, logger } = makeSetup({ device: { type: 'Fan' }, config: { matterMode: 'matter', model: 'zhimi.fan.za5' } });
  setup.attach(miotDevice, setup.device, { model: 'zhimi.fan.za5' });
  await setup.prepareConnection();
  assert.deepEqual(miotDevice.calls, []);
  assert.deepEqual(setup.getExposure(), HAP_ONLY);
  assert.deepEqual(logger.lines.warn, []);
  assert.deepEqual(logger.lines.info, []);
});

test('a robot with a working local connection stays local and is exposed through Matter', async () => {
  const { setup, miotDevice, device, logger } = makeSetup();
  await setup.prepareConnection();
  assert.deepEqual(miotDevice.calls, ['setConnection:auto', 'connect'], 'local first, stays local when it works');
  assert.equal(device.detected, true, 'local capabilities detected');
  assert.equal(setup.localReady, true);
  assert.deepEqual(setup.getExposure(), MATTER_ONLY);
  assert.ok(logger.lines.info.includes('Local MIOT connection succeeded. Matter robot control will stay local.'));
  assert.ok(logger.lines.info.includes('Robot cleaner is connected through local MIOT for Homebridge Matter.'));
});

test('a robot without a working connection falls back to HomeKit with one warning', async () => {
  const { setup, logger } = makeSetup({ miot: { localWorks: false } });
  await setup.prepareConnection();
  assert.equal(setup.localReady, false);
  assert.deepEqual(setup.getExposure(), HAP_ONLY);
  assert.deepEqual(setup.getExposure(), HAP_ONLY);
  assert.deepEqual(logger.lines.warn, ['Local MIOT setup failed (timeout), and no MiCloud fallback is available. the HAP robot switch will be used.']);
});

test('a robot whose local connection fails uses the MiCloud when it has one', async () => {
  const { setup, logger } = makeSetup({ miot: { localWorks: false, usesMiCloud: true } });
  await setup.prepareConnection();
  assert.deepEqual(setup.getExposure(), MATTER_ONLY);
  assert.deepEqual(logger.lines.warn, []);
  assert.ok(logger.lines.info.includes('Robot cleaner local MIOT setup failed. Using MiCloud for Homebridge Matter.'));
});

test('the cloud connection does not try the local one', async () => {
  const { setup, miotDevice, logger } = makeSetup({ config: { matterMode: 'matter', matterConnection: 'cloud' }, miot: { usesMiCloud: true } });
  await setup.prepareConnection();
  assert.deepEqual(miotDevice.calls, []);
  assert.deepEqual(setup.getExposure(), MATTER_ONLY);
  assert.ok(logger.lines.info.includes('Homebridge Matter is enabled for this robot. Using the selected MiCloud connection.'));
});

test('without Homebridge Matter a robot uses HomeKit, and only a requested mode warns', async () => {
  const requested = makeSetup({ ready: false });
  await requested.setup.prepareConnection();
  assert.deepEqual(requested.miotDevice.calls, [], 'no local attempt without Matter');
  assert.deepEqual(requested.setup.getExposure(), HAP_ONLY);
  assert.deepEqual(requested.logger.lines.warn, ['Matter mode "matter" requested, but Homebridge Matter is unavailable or disabled. Falling back to the HAP robot switch.']);

  const auto = makeSetup({ ready: false, config: { matterMode: 'auto' } });
  await auto.setup.prepareConnection();
  assert.deepEqual(auto.setup.getExposure(), HAP_ONLY);
  assert.deepEqual(auto.logger.lines.warn, []);
});

test('the HomeKit dock switch adds a HomeKit accessory next to the Matter one', async () => {
  const matterOnly = makeSetup({ config: { matterMode: 'matter', matterHomeKitDockSwitch: true } });
  await matterOnly.setup.prepareConnection();
  const exposure = matterOnly.setup.getExposure();
  assert.deepEqual(exposure, { hap: false, matter: true, homeKitDockSwitch: true });
  assert.equal(matterOnly.setup.exposesHap(exposure), true);
  assert.deepEqual(matterOnly.setup.getHapAccessoryConfig(exposure), {
    matterMode: 'matter', matterHomeKitDockSwitch: true, _matterHomeKitDockSwitchEnabled: true, _matterHomeKitDockSwitchOnly: true
  });

  const both = makeSetup({ config: { matterMode: 'both', matterHomeKitDockSwitch: true } });
  await both.setup.prepareConnection();
  assert.equal(both.setup.getHapAccessoryConfig(both.setup.getExposure())._matterHomeKitDockSwitchOnly, false);

  const plain = makeSetup();
  await plain.setup.prepareConnection();
  const plainExposure = plain.setup.getExposure();
  assert.equal(plain.setup.exposesHap(plainExposure), false);
  assert.equal(plain.setup.getHapAccessoryConfig(plainExposure), plain.setup.config, 'the config itself without the switch');
});

test('a new Matter accessory is registered with the uuid and the room cache file', async () => {
  const { setup, calls, device, api, logger } = makeSetup();
  assert.equal(await setup.registerAccessory(), true);
  assert.deepEqual(device.initCalls, [['matter-uuid', setup.config, api, { model: 'dreame.vacuum.p2009' }, null, { roomCacheFile: '/prefs/matter_rooms.json' }]]);
  assert.deepEqual(calls.registered, [['homebridge-miot', 'miot', [{ UUID: 'matter-uuid' }]]]);
  assert.ok(logger.lines.info.includes('Registering Matter robot accessory!'));
});

test('a restored Matter accessory is reattached, not registered again', async () => {
  const { setup, calls, device, logger } = makeSetup();
  const restored = { UUID: 'matter-uuid' };
  setup.setRestoredAccessory(restored);
  assert.equal(await setup.registerAccessory(), true);
  assert.equal(device.initCalls[0][4], restored);
  assert.deepEqual(calls.registered, []);
  assert.ok(logger.lines.info.includes('Reattached cached Matter robot accessory.'));
});

test('a Matter accessory that cannot be built only disables Matter for the device', async () => {
  const notBuilt = makeSetup({ device: { matterAccessory: null } });
  assert.equal(await notBuilt.setup.registerAccessory(), false);
  assert.deepEqual(notBuilt.logger.lines.warn, ['Matter robot accessory could not be built. The robot will not be exposed through Matter.']);

  const failing = makeSetup({ device: { initFails: true } });
  assert.equal(await failing.setup.registerAccessory(), false);
  assert.deepEqual(failing.logger.lines.warn, ['Failed to set up the Matter robot accessory: no api. The robot will not be exposed through Matter.']);
  assert.deepEqual(failing.calls.registered, []);
});

test('a restored Matter accessory is removed when the device no longer uses Matter', async () => {
  const { setup, calls } = makeSetup({ config: {} });
  await setup.removeStaleAccessory();
  assert.deepEqual(calls.unregistered, [], 'nothing to remove');

  const restored = { UUID: 'matter-uuid' };
  setup.setRestoredAccessory(restored);
  await setup.removeStaleAccessory();
  assert.deepEqual(calls.unregistered, [['homebridge-miot', 'miot', [restored]]]);
  assert.equal(setup.restoredAccessory, null);
});

test('the local connection setting tries the local connection first, like auto', async () => {
  const { setup, miotDevice } = makeSetup({ config: { matterMode: 'matter', matterConnection: 'local' } });
  await setup.prepareConnection();
  assert.deepEqual(miotDevice.calls, ['setConnection:auto', 'connect']);
  assert.equal(setup.localReady, true);
});

test('a robot that requires the MiCloud keeps it with the local setting when the local connection fails', async () => {
  // as before: "local" only switched forceMiCloud off, so a model that requires the MiCloud
  // still used it when the local connection did not work
  const MiotDevice = require('../lib/protocol/MiotDevice.js');
  const md = new MiotDevice('192.0.2.60', 'token', '4242', 'viomi.vacuum.v8', 'Robot', makeLogger());
  md.setRequiresMiCloud(true);
  md.setConnection(new MatterDeviceSetup({ config: { matterMode: 'matter', matterConnection: 'local' }, logger: makeLogger() }).getConnection());
  md.connection._connectToLocalDevice = async () => { throw new Error('timeout'); };
  await assert.rejects(() => md.connect(), /timeout/);
  assert.equal(md.shouldUseMiCloud(), true, 'the MiCloud after the failed local connection');

  const working = new MiotDevice('192.0.2.61', 'token', '4243', 'viomi.vacuum.v8', 'Robot', makeLogger());
  working.setRequiresMiCloud(true);
  working.setConnection(Connection.AUTO);
  working.connection._connectToLocalDevice = async () => { working.connection.localConnected = true; };
  await working.connect();
  assert.equal(working.shouldUseMiCloud(), false, 'stays local when it works');
});
