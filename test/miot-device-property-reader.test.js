const assert = require('node:assert/strict');
const test = require('node:test');

const Events = require('../lib/constants/Events.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const BaseDevice = require('../lib/base/BaseDevice.js');

// A device class that reads its state another way registers a property reader. The property
// polling then calls it instead of get_properties, and keeps its retries, reconnects and events.
// A device class that writes another way overrides AbstractDevice.writePropertyValue.

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };

function makeDevice(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const md = new MiotDevice('192.0.2.90', 'token', '4242', 'yeelink.light.color3', 'Bulb', noopLogger);
  md.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:light:00007802:yeelink-color3:1","description":"Light"}');
  md.addPropertyByString('light:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:yeelink-color3:1","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
  md.addPropertyByString('light:brightness', '{"siid":2,"piid":2,"type":"urn:miot-spec-v2:property:brightness:0000000D:yeelink-color3:1","description":"Brightness","format":"uint8","access":["read","write","notify"],"valueRange":[1,100,1]}');
  md.connection.localConnected = true;
  md.connection.getMiotProperties = async () => assert.fail('no get_properties with a reader');
  const events = [];
  for (const event of [Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, Events.MIOT_DEVICE_DISCONNECTED, Events.MIOT_DEVICE_PROPERTY_POLLING_UNSUPPORTED]) {
    md.on(event, () => events.push(event));
  }
  t.after(() => md.stop());
  return { md, events };
}

test('the polling reads the properties with the reader instead of get_properties', async t => {
  const { md, events } = makeDevice(t);
  let reads = 0;
  md.setPropertyReader(async () => {
    reads++;
    return [{ siid: 2, piid: 1, value: true }, { siid: 2, piid: 2, value: 40 + reads }, { siid: 9, piid: 9, value: 1 }];
  });

  md.startPropertyPolling();
  await flush();
  assert.equal(reads, 1, 'the initial fetch');
  assert.equal(md.getProperty('light:on').getValue(), true);
  assert.equal(md.getProperty('light:brightness').getValue(), 41);
  assert.deepEqual(events, [Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE]);

  t.mock.timers.tick(md.getPollingInterval());
  await flush();
  assert.equal(reads, 2, 'every polling interval');
  assert.equal(md.getProperty('light:brightness').getValue(), 42);
  assert.deepEqual(events, [Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED]);
});

test('a reader that keeps failing disconnects the device like failed polls do', async t => {
  const { md, events } = makeDevice(t);
  let works = true;
  md.setPropertyReader(async () => {
    if (!works) throw new Error('Call to device timed out');
    return [{ siid: 2, piid: 1, value: true }];
  });
  md.connection._connectToLocalDevice = async () => { md.connection.localConnected = true; };

  md.startPropertyPolling();
  await flush();
  works = false;
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(md.getPollingInterval());
    await flush();
  }
  assert.equal(md.isConnected(), false);
  assert.ok(events.includes(Events.MIOT_DEVICE_DISCONNECTED));

  // the device answers again: reconnected after one interval, polled with the reader again
  works = true;
  t.mock.timers.tick(md.connection.getReconnectInterval());
  await flush();
  assert.equal(md.isConnected(), true);
  assert.equal(events.filter(event => event === Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE).length, 2);
});

test('a reader that answers no array fails the poll', async t => {
  const { md } = makeDevice(t);
  md.setPropertyReader(async () => ({ power: 'on' }));
  await assert.rejects(() => md.requestAllProperties(), /Expected an array/);
});

test('a reader set after the polling stopped as unsupported starts the polling again', async t => {
  const { md, events } = makeDevice(t);
  md.connection.getMiotProperties = async () => { throw Object.assign(new Error('Method not found'), { code: -32601 }); };
  md.startPropertyPolling();
  await flush();
  assert.deepEqual(events, [Events.MIOT_DEVICE_PROPERTY_POLLING_UNSUPPORTED]);
  assert.equal(md.updateDevicePropertiesInterval, undefined);

  md.setPropertyReader(async () => [{ siid: 2, piid: 1, value: true }]);
  await flush();
  assert.equal(md.getProperty('light:on').getValue(), true);
  assert.ok(md.updateDevicePropertiesInterval, 'polling again');
  assert.deepEqual(events.slice(1), [Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE]);
});

test('a reader set on a stopped device does not start the polling', async t => {
  const { md } = makeDevice(t);
  md.connection.getMiotProperties = async () => { throw Object.assign(new Error('Method not found'), { code: -32601 }); };
  md.startPropertyPolling();
  await flush();
  md.stop();
  md.setPropertyReader(async () => assert.fail('not read'));
  await flush();
  assert.equal(md.updateDevicePropertiesInterval, undefined);
});

test('a single property request also uses the reader', async t => {
  const { md } = makeDevice(t);
  md.setPropertyReader(async () => [{ siid: 2, piid: 1, value: false }, { siid: 2, piid: 2, value: 70 }]);
  assert.deepEqual(await md.requestPropertyChunk(['light:brightness']), { 'light:brightness': 70 });
});

test('setPropertyValue sends the adjusted value through writePropertyValue', async t => {
  const { md } = makeDevice(t);
  md.connection.setMiotProperties = async () => assert.fail('not written with MIoT');
  const writes = [];
  class Bulb extends BaseDevice {
    async writePropertyValue(prop, value) {
      writes.push([prop.getName(), value]);
      return 'ok';
    }
  }
  const bulb = new Bulb(md, 'Bulb', noopLogger);
  assert.equal(await bulb.setPropertyValue('light:brightness', 500), 'ok');
  assert.deepEqual(writes, [['light:brightness', 100]], 'adjusted to the range');

  md.getProperty('light:brightness').updateInternalValue(100);
  assert.equal(await bulb.setPropertyValue('light:brightness', 100), undefined);
  assert.equal(writes.length, 1, 'the same value is not sent again');
});

test('the reader runs once per poll, not once per property chunk', async t => {
  const { md } = makeDevice(t);
  md.setAllPropRequestChunkSize(1);
  let reads = 0;
  md.setPropertyReader(async () => { reads++; return [{ siid: 2, piid: 1, value: true }]; });
  await md.requestAllProperties();
  assert.equal(reads, 1);
});

test('deviceSpecificSetup runs at the end of initDevice, after requiresMiCloud is applied', async t => {
  const { md } = makeDevice(t);
  const seen = [];
  class Bulb extends BaseDevice {
    requiresMiCloud() { return false; }
    deviceSpecificSetup() {
      seen.push(this.getMiotDevice().shouldUseMiCloud());
      this.getMiotDevice().setPropertyReader(async () => [{ siid: 2, piid: 1, value: true }]);
    }
  }
  md.connection.setRequiresMiCloud(true); // what the device class changes in initDevice
  await new Bulb(md, 'Bulb', noopLogger).initDevice();
  assert.deepEqual(seen, [false], 'once, with the requiresMiCloud of the device class');
  await md.requestAllProperties();
  assert.equal(md.getProperty('light:on').getValue(), true, 'the registered reader is used');
});
