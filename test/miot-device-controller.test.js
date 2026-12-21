const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const DeviceFactory = require('../lib/factories/DeviceFactory.js');
const DevTypes = require('../lib/constants/DevTypes.js');
const Events = require('../lib/constants/Events.js');
const Connection = require('../lib/constants/Connection.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const MiotSpecUtils = require('../lib/spec/MiotSpecUtils.js');
const { MiotNameResolver } = require('../lib/utils/MiotNameResolver.js');
const DeviceConfig = require('../lib/platform/DeviceConfig.js');
const MiotDeviceController = require('../lib/platform/MiotDeviceController.js');

// MiotDeviceController sets up one device without Homebridge and reports it through events.

function makeLog() {
  const lines = { info: [], warn: [], error: [], debug: [] };
  return { lines, info: m => lines.info.push(m), warn: m => lines.warn.push(m), error: m => lines.error.push(m), debug: m => lines.debug.push(m) };
}

function makeFakeDevice(type = 'Fan') {
  return {
    initCalls: [],
    legacyLocalControl: null,
    setLegacyLocalControl(enabled) { this.legacyLocalControl = enabled; },
    async initDevice(chunkSize) { this.initCalls.push(chunkSize); },
    getMiotSpec: () => ({ type: 'urn:miot-spec-v2:device:fan:0000A005:zhimi-za5:1' }),
    getMiotSpecUrl: () => null,
    setHomeKitNameResolver(resolver) { this.nameResolver = resolver; },
    getType: () => type,
    getDeviceName: () => 'Smartmi Standing Fan 3'
  };
}

// Creates a controller in a temporary storage path. identify() is replaced so that the device
// is "identified" right away, without a network.
async function makeController(t, config = {}, { fakeDevice = makeFakeDevice(), storage = {} } = {}) {
  const storagePath = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-controller-'));
  t.after(() => fs.rm(storagePath, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(storage)) {
    await fs.mkdir(path.dirname(path.join(storagePath, file)), { recursive: true });
    await fs.writeFile(path.join(storagePath, file), content);
  }

  const created = [];
  t.mock.method(DeviceFactory, 'createDevice', async (...args) => { created.push(args); return fakeDevice; });
  t.mock.method(MiotNameResolver, 'create', async () => new MiotNameResolver());
  t.mock.method(MiotDevice.prototype, 'identify', function () { this.emit(Events.MIOT_DEVICE_IDENTIFIED, this); });

  const log = makeLog();
  const deviceConfig = new DeviceConfig({ name: 'Fan', ip: '192.0.2.40', token: 'cd'.repeat(16), ...config }, { storagePath, globalMiCloudConfig: { username: 'me' } });
  const controller = new MiotDeviceController(deviceConfig, { log });
  return { controller, deviceConfig, storagePath, log, created, fakeDevice };
}

const deviceReady = controller => new Promise(resolve => controller.once(MiotDeviceController.DEVICE_READY, (device, ctrl) => resolve({ device, ctrl })));

test('start() creates the device class and reports it with deviceReady', async t => {
  const { controller, deviceConfig, log, created, fakeDevice } = await makeController(t, { model: 'zhimi.fan.za5', propertyChunkSize: 4 });
  const ready = deviceReady(controller);
  await controller.start();
  const { device, ctrl } = await ready;

  assert.equal(device, fakeDevice);
  assert.equal(ctrl, controller);
  assert.equal(controller.getDevice(), fakeDevice);
  assert.deepEqual(fakeDevice.initCalls, [4], 'initialized with the chunk size');
  assert.ok(fakeDevice.nameResolver instanceof MiotNameResolver);
  assert.equal(created[0][0], controller.getMiotDevice());
  assert.equal(created[0][1], deviceConfig.getSpecDir());
  assert.equal(await fs.stat(deviceConfig.getSpecDir()).then(s => s.isDirectory()), true, 'spec directory created');
  assert.ok(log.lines.info.includes('[Fan] Got device configuration, initializing device with name: Fan'));
  assert.ok(log.lines.info.includes('[Fan] Successfully created a Fan device! It is a Smartmi Standing Fan 3.'));
});

test('the MiotDevice gets the settings of the config', async t => {
  const { controller, fakeDevice } = await makeController(t, { model: 'zhimi.fan.za5', deviceId: '77', pollingInterval: 20, localSubscribe: true, localDiscovery: true, legacyLocalControl: true });
  const ready = deviceReady(controller);
  await controller.start();
  await ready;
  const miotDevice = controller.getMiotDevice();
  assert.equal(miotDevice.connection.ip, '192.0.2.40');
  assert.equal(miotDevice.getDeviceId(), '77');
  assert.equal(miotDevice.model, 'zhimi.fan.za5');
  assert.equal(miotDevice.pollingInterval, 20000);
  assert.equal(miotDevice.isLocalSubscribeEnabled(), true);
  assert.equal(miotDevice.connection.localDiscovery, true);
  assert.equal(miotDevice.connection.miCloudConfig.getUsername(), 'me');
  assert.equal(fakeDevice.legacyLocalControl, true);
});

test('without a configured model and device id the cached ones are used', async t => {
  const fileId = '1920240_' + 'cd'.repeat(16);
  const { controller } = await makeController(t, {}, {
    storage: {
      [`.xiaomiMiot/info_${fileId}`]: JSON.stringify({ model: 'zhimi.fan.za4', deviceId: '99' }),
      '.miot_micloud/cachedSession': JSON.stringify({ loggedInAt: 'yesterday' })
    }
  });
  await controller.start();
  const miotDevice = controller.getMiotDevice();
  assert.equal(miotDevice.model, 'zhimi.fan.za4');
  assert.equal(miotDevice.getDeviceId(), '99');
  assert.deepEqual(controller.getCachedDeviceInfo(), { model: 'zhimi.fan.za4', deviceId: '99' });
  assert.deepEqual(miotDevice.connection.miCloudConfig.getCachedSession(), { loggedInAt: 'yesterday' });
});

test('the connection can be chosen before start()', async t => {
  const { controller } = await makeController(t, { model: 'zhimi.fan.za5', micloud: { forceMiCloud: true } });
  await controller.start();
  assert.equal(controller.getMiotDevice().connection.getConnection(), null, 'by default the device decides');
  assert.equal(controller.getMiotDevice().shouldUseMiCloud(), true, 'forceMiCloud');

  const { controller: local } = await makeController(t, { model: 'zhimi.fan.za5', micloud: { forceMiCloud: true } });
  local.setConnection(Connection.LOCAL);
  await local.start();
  assert.equal(local.getMiotDevice().connection.getConnection(), Connection.LOCAL);
  assert.equal(local.getMiotDevice().shouldUseMiCloud(), false);
});

test('a connected device updates the device info cache, a fetched spec is saved', async t => {
  const { controller, deviceConfig } = await makeController(t, { model: 'zhimi.fan.za5' });
  const savedSpecs = [];
  t.mock.method(MiotSpecUtils, 'saveCachedSpec', (...args) => savedSpecs.push(args));
  await controller.start();
  const miotDevice = controller.getMiotDevice();
  t.mock.method(miotDevice, 'getDeviceId', () => '4242');
  t.mock.method(miotDevice, 'getFirmwareRevision', () => '2.0.1');
  t.mock.method(miotDevice, 'getMiotSpec', () => ({ type: 'spec' }));

  miotDevice.emit(Events.MIOT_DEVICE_CONNECTED, miotDevice);
  assert.deepEqual(controller.getCachedDeviceInfo(), { model: 'zhimi.fan.za5', deviceId: '4242', firmwareRev: '2.0.1' });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(JSON.parse(await fs.readFile(deviceConfig.getDeviceInfoFile(), 'utf8')), { model: 'zhimi.fan.za5', deviceId: '4242', firmwareRev: '2.0.1' });

  miotDevice.emit(Events.MIOT_DEVICE_SPEC_FETCHED, miotDevice);
  assert.deepEqual(savedSpecs, [['zhimi.fan.za5', deviceConfig.getSpecDir(), { type: 'spec' }, controller.getLogger()]]);
});

test('the device is only set up once', async t => {
  const { controller, created } = await makeController(t, { model: 'zhimi.fan.za5' });
  let readyCount = 0;
  controller.on(MiotDeviceController.DEVICE_READY, () => { readyCount++; });
  await controller.start();
  await new Promise(resolve => setImmediate(resolve));
  const miotDevice = controller.getMiotDevice();
  miotDevice.emit(Events.MIOT_DEVICE_IDENTIFIED, miotDevice);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(created.length, 1);
  assert.equal(readyCount, 1);
});

test('a failing deviceReady listener is logged and does not become an unhandled rejection', async t => {
  const { controller, log } = await makeController(t, { model: 'zhimi.fan.za5' });
  const unhandled = [];
  const onUnhandled = err => unhandled.push(err);
  process.on('unhandledRejection', onUnhandled);
  t.after(() => process.off('unhandledRejection', onUnhandled));

  const order = [];
  controller.on(MiotDeviceController.DEVICE_READY, async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
    order.push('first');
  });
  controller.on(MiotDeviceController.DEVICE_READY, async () => {
    order.push('second');
    throw new Error('register failed');
  });
  await controller.start();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(order, ['first', 'second'], 'the listeners run one after another');
  assert.deepEqual(log.lines.error, ['[Fan] Failed to initialize device Fan: register failed']);
  assert.deepEqual(unhandled, []);
});

test('no deviceReady when the device class cannot be created', async t => {
  const { controller, log } = await makeController(t, { model: 'zhimi.fan.za5' }, { fakeDevice: null });
  controller.on(MiotDeviceController.DEVICE_READY, () => assert.fail('not ready'));
  await controller.start();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(log.lines.warn.includes('[Fan] Something went wrong during device creation! Initialization failed, cannot create device!'));
});

test('an unsupported device is reported with a warning', async t => {
  const { controller, log } = await makeController(t, { model: 'zhimi.fan.za5' }, { fakeDevice: makeFakeDevice(DevTypes.UNKNOWN) });
  const ready = deviceReady(controller);
  await controller.start();
  await ready;
  assert.ok(log.lines.warn.includes('[Fan] Device not supported! Using a generic device with limited properties! Consider requesting device support!'));
});

test('startPolling() and stop() go to the MiotDevice, the config decides isEnabled()', async t => {
  const { controller } = await makeController(t, { model: 'zhimi.fan.za5', deviceEnabled: false });
  controller.stop(); // before start(): nothing to stop
  await controller.start();
  const miotDevice = controller.getMiotDevice();
  const polling = t.mock.method(miotDevice, 'startPropertyPolling', () => {});
  const stopped = t.mock.method(miotDevice, 'stop', () => {});
  controller.startPolling();
  controller.stop();
  assert.equal(polling.mock.callCount(), 1);
  assert.equal(stopped.mock.callCount(), 1);
  assert.equal(controller.isEnabled(), false);
});
