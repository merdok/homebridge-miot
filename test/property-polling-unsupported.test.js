const assert = require('node:assert/strict');
const test = require('node:test');

const Events = require('../lib/constants/Events.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const BaseDevice = require('../lib/base/BaseDevice.js');

// A device that answers get_properties over the local network with "unknown_method" does not
// support MIoT locally. MiotDevice stops the polling and tells the device class. Unless the device
// class reads the properties another way, it warns once and says what to do, for every device
// type (the warning used to talk about a Matter accessory).

class PurifierDevice extends BaseDevice {}

async function makeDevice(send, { DeviceClass = PurifierDevice } = {}) {
  const warnings = [];
  const logger = { info() {}, warn: msg => warnings.push(String(msg)), error() {}, debug() {}, deepDebug() {} };
  const device = new MiotDevice('192.0.2.1', 'token', '123', 'test.purifier.v1', 'Purifier', logger);
  device.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:air-purifier:00007811:test-v1:1","description":"Air Purifier"}');
  device.addPropertyByString('air-purifier:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:test-v1:1","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
  device.connection.localConnected = true;
  device.started = true; // as after startPropertyPolling()
  device.setConnection('local');
  device.connection.miioProtocol = {
    send: async (ip, method, params) => send(method, params),
    getDevice: () => ({ deviceInfo: { model: 'test.purifier.v1' } })
  };
  const deviceClass = new DeviceClass(device, 'Purifier', logger);
  await deviceClass.initDevice();
  return { device, deviceClass, warnings };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

const EXPECTED_WARNING = 'Local MIOT property polling is not supported by test.purifier.v1! Device returned unknown_method for get_properties. ' +
  'Stopping property polling for this device, so it shows no state updates. ' +
  'Use the MiCloud for this device (forceMiCloud), or check it with "Test device" in the plugin settings or the miot test command.';

test('a device without local MIoT support stops polling with one warning that says what to do', async t => {
  const { device, deviceClass, warnings } = await makeDevice(() => 'unknown_method');
  t.after(() => device._clearTimeoutAndInterval());
  const unavailable = [];
  deviceClass.on(Events.PROPERTY_POLLING_UNAVAILABLE, err => unavailable.push(err));
  await device._startPropertyPolling();
  await settle();
  assert.deepEqual(warnings, [EXPECTED_WARNING]);
  assert.equal(unavailable.length, 1, 'the device class reports it');
  assert.equal(device.updateDevicePropertiesInterval, undefined, 'no polling');
  assert.equal(device.propertyPollingUnsupported, true);

  // starting again (e.g. after a reconnect) does not poll and does not repeat the long warning
  await device._startPropertyPolling();
  assert.equal(device.updateDevicePropertiesInterval, undefined);
  assert.deepEqual(warnings.slice(1), ['Property polling is disabled because this device does not support local MIOT property polling.']);
});

test('the warning no longer talks about a Matter accessory', async t => {
  const { device, warnings } = await makeDevice(() => 'unknown_method');
  t.after(() => device._clearTimeoutAndInterval());
  await device._startPropertyPolling();
  await settle();
  assert.doesNotMatch(warnings.join('\n'), /Matter/);
});

test('a device that answers get_properties keeps polling', async t => {
  const { device, warnings } = await makeDevice((method, params) => params.map(p => ({ ...p, code: 0, value: true })));
  t.after(() => device._clearTimeoutAndInterval());
  await device._startPropertyPolling();
  assert.deepEqual(warnings, []);
  assert.ok(device.updateDevicePropertiesInterval, 'polling');
  assert.equal(device.getProperty('air-purifier:on').getValue(), true);
});

test('a device class that reads its state another way takes over without the warning', async t => {
  class OwnReader extends BaseDevice {
    async propertyPollingUnsupported() {
      this.getMiotDevice().updatePropertyValues([{ siid: 2, piid: 1, value: false }], { initial: true });
      return true;
    }
  }
  const { device, deviceClass, warnings } = await makeDevice(() => 'unknown_method', { DeviceClass: OwnReader });
  t.after(() => device._clearTimeoutAndInterval());
  deviceClass.on(Events.PROPERTY_POLLING_UNAVAILABLE, () => assert.fail('not unavailable'));
  const fetched = new Promise(resolve => device.once(Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, resolve));
  await device._startPropertyPolling();
  await fetched;
  await settle();
  assert.deepEqual(warnings, []);
  assert.equal(device.getProperty('air-purifier:on').getValue(), false);
});
