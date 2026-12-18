const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const DeviceFactory = require('../lib/factories/DeviceFactory.js');
const DevTypes = require('../lib/constants/DevTypes.js');
const Events = require('../lib/constants/Events.js');
const Connection = require('../lib/constants/Connection.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const { MiotNameResolver } = require('../lib/utils/MiotNameResolver.js');
const { runDeviceCheck, describeDeviceClass } = require('../lib/tools/DeviceCheck.js');

// runDeviceCheck sets a device up like the plugin and reports its class and values.

const quietLog = { info() {}, warn() {}, error() {}, debug() {} };

function fakeDeviceClass({ type = 'Fan', requiresMiCloud = false } = {}) {
  return class ZhimiFanZa5 extends EventEmitter {
    constructor(miotDevice) { super(); this.miotDevice = miotDevice; }
    async initDevice() { this.miotDevice.setRequiresMiCloud(requiresMiCloud); } // like AbstractDevice
    getMiotSpec() { return null; }
    getMiotSpecUrl() { return null; }
    setHomeKitNameResolver() {}
    getType() { return type; }
    getDeviceName() { return 'Smartmi Standing Fan 3'; }
    requiresMiCloud() { return requiresMiCloud; }
  };
}

// onPoll(miotDevice, device) plays the device answering the initial property fetch.
async function check(t, { deviceClass = fakeDeviceClass(), onPoll, model = 'zhimi.fan.za5', timeoutMs = 2000 } = {}) {
  const storagePath = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-device-check-'));
  t.after(() => fs.rm(storagePath, { recursive: true, force: true }));
  let device;
  t.mock.method(DeviceFactory, 'createDevice', async miotDevice => {
    miotDevice.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:fan:00007808:zhimi-za5:1","description":"Fan"}');
    miotDevice.addPropertyByString('fan:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:zhimi-za5:1","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
    miotDevice.addPropertyByString('fan:mode', '{"siid":2,"piid":7,"type":"urn:miot-spec-v2:property:mode:00000008:zhimi-za5:1","description":"Mode","format":"uint8","access":["read","write","notify"]}');
    miotDevice.addPropertyByString('fan:off-delay', '{"siid":2,"piid":10,"type":"urn:miot-spec-v2:property:off-delay-time:00000053:zhimi-za5:1","description":"Off Delay","format":"uint32","access":["write"]}');
    device = new deviceClass(miotDevice);
    return device;
  });
  t.mock.method(MiotNameResolver, 'create', async () => new MiotNameResolver());
  t.mock.method(MiotDevice.prototype, 'identify', function () { this.emit(Events.MIOT_DEVICE_IDENTIFIED, this); });
  const stopped = t.mock.method(MiotDevice.prototype, 'stop');
  let polled;
  t.mock.method(MiotDevice.prototype, 'startPropertyPolling', function () { polled = this; if (onPoll) onPoll(this, device); });
  const result = await runDeviceCheck({ ip: '192.0.2.50', token: 'ef'.repeat(16), model, storagePath, log: quietLog, timeoutMs });
  return { result, stopped, miotDevice: polled };
}

const answer = miotDevice => {
  miotDevice.getProperty('fan:on').updateInternalValue(true);
  miotDevice.emit(Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, miotDevice);
};

test('a device that answers is reported with its class and values', async t => {
  const { result, stopped } = await check(t, { onPoll: answer });
  assert.equal(result.ok, true);
  assert.equal(result.info.model, 'zhimi.fan.za5');
  assert.equal(result.info.name, 'Smartmi Standing Fan 3');
  assert.equal(result.info.type, 'Fan');
  assert.deepEqual(result.info.deviceClass, { kind: 'model', text: 'a device class for this model (ZhimiFanZa5)' });
  assert.equal(result.info.requiresMiCloud, false);
  assert.deepEqual(result.properties, [
    { name: 'fan:on', id: '2.1', value: true, read: true },
    { name: 'fan:mode', id: '2.7', value: result.properties[1].value, read: false }
  ], 'a write-only property is not listed');
  assert.equal(stopped.mock.callCount(), 1, 'the device is stopped afterwards');
});

test('a model the plugin uses the MiCloud for is read over the local network', async t => {
  const { result, miotDevice } = await check(t, { deviceClass: fakeDeviceClass({ requiresMiCloud: true }), onPoll: miotDevice => {
    miotDevice.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miotDevice);
  } });
  assert.equal(result.ok, true);
  assert.equal(result.info.requiresMiCloud, true);
  assert.equal(miotDevice.getConnection(), Connection.LOCAL, 'the check only uses the local network');
  assert.equal(miotDevice.shouldUseMiCloud(), false);
});

test('a device without local MIoT support is reported right away', async t => {
  const started = Date.now();
  // what the device class reports when it cannot read the properties another way either
  const { result } = await check(t, { onPoll: (miotDevice, device) => device.emit(Events.PROPERTY_POLLING_UNAVAILABLE), timeoutMs: 5000 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'The device does not answer MIoT property requests over the local network.');
  assert.equal(result.info.model, 'zhimi.fan.za5');
  assert.ok(Date.now() - started < 2000, 'without waiting for the timeout');
});

test('a device that does not answer is reported after the wait time, and stopped', async t => {
  const { result, stopped } = await check(t, { timeoutMs: 300 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'The device did not answer within 0.3 seconds. Check the ip and the token with miot test.');
  assert.equal(stopped.mock.callCount(), 1);
});

test('the device class is described by how the plugin supports the model', () => {
  const device = (type, name = 'FanDevice') => ({ getType: () => type, constructor: { name } });
  assert.equal(describeDeviceClass(device(DevTypes.UNKNOWN), 'a.b.c').kind, 'unknown');
  assert.equal(describeDeviceClass(device(DevTypes.CUSTOM), 'a.b.c').kind, 'custom');
  assert.equal(describeDeviceClass(device(DevTypes.GENERIC), 'a.b.c').kind, 'generic');
  assert.deepEqual(describeDeviceClass(device('Fan', 'ZhimiFanZa5'), 'zhimi.fan.za5'), { kind: 'model', text: 'a device class for this model (ZhimiFanZa5)' });
  assert.deepEqual(describeDeviceClass(device('Fan'), 'zhimi.fan.unknown1'), { kind: 'type', text: 'the Fan device type, identified from the spec, not all functions might work' });
});
