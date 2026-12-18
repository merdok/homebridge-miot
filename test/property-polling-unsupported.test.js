const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');

// A device that answers get_properties over the local network with "unknown_method" does not
// support MIoT locally. Its polling stops with one warning that says what to do, for every
// device type (the warning used to talk about a Matter accessory).

function makeDevice(send) {
  const warnings = [];
  const logger = { info() {}, warn: msg => warnings.push(String(msg)), error() {}, debug() {}, deepDebug() {} };
  const device = new MiotDevice('192.0.2.1', 'token', '123', 'test.purifier.v1', 'Purifier', logger);
  device.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:air-purifier:00007811:test-v1:1","description":"Air Purifier"}');
  device.addPropertyByString('air-purifier:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:test-v1:1","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
  device.localConnected = true;
  device.started = true; // as after startPropertyPolling()
  device.miCloudDisabled = true; // local connection
  device.miioProtocol = {
    send: async (ip, method, params) => send(method, params),
    getDevice: () => ({ deviceInfo: { model: 'test.purifier.v1' } })
  };
  return { device, warnings };
}

const EXPECTED_WARNING = 'Local MIOT property polling is not supported by test.purifier.v1! Device returned unknown_method for get_properties. ' +
  'Stopping property polling for this device, so it shows no state updates. ' +
  'Use the MiCloud for this device (forceMiCloud), or check it with "Test device" in the plugin settings or the miot test command.';

test('a device without local MIoT support stops polling with one warning that says what to do', async t => {
  const { device, warnings } = makeDevice(() => 'unknown_method');
  t.after(() => device._clearTimeoutAndInterval());
  await device._startPropertyPolling();
  assert.deepEqual(warnings, [EXPECTED_WARNING]);
  assert.equal(device.updateDevicePropertiesInterval, undefined, 'no polling');
  assert.equal(device.propertyPollingUnsupported, true);

  // starting again (e.g. after a reconnect) does not poll and does not repeat the long warning
  await device._startPropertyPolling();
  assert.equal(device.updateDevicePropertiesInterval, undefined);
  assert.deepEqual(warnings.slice(1), ['Property polling is disabled because this device does not support local MIOT property polling.']);
});

test('the warning no longer talks about a Matter accessory', async t => {
  const { device, warnings } = makeDevice(() => 'unknown_method');
  t.after(() => device._clearTimeoutAndInterval());
  await device._startPropertyPolling();
  assert.doesNotMatch(warnings.join('\n'), /Matter/);
});

test('a device that answers get_properties keeps polling', async t => {
  const { device, warnings } = makeDevice((method, params) => params.map(p => ({ ...p, code: 0, value: true })));
  t.after(() => device._clearTimeoutAndInterval());
  await device._startPropertyPolling();
  assert.deepEqual(warnings, []);
  assert.ok(device.updateDevicePropertiesInterval, 'polling');
  assert.equal(device.getProperty('air-purifier:on').getValue(), true);
});

test('a model specific local reader answers instead, so polling keeps running', async t => {
  const { device, warnings } = makeDevice(() => 'unknown_method');
  t.after(() => device._clearTimeoutAndInterval());
  device.setLocalPropertyReader(params => params.map(p => ({ ...p, code: 0, value: false })));
  await device._startPropertyPolling();
  assert.deepEqual(warnings, []);
  assert.ok(device.updateDevicePropertiesInterval, 'polling');
});
