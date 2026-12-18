const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');

// stop() ends the polling, the reconnect retries and the LAN push updates. A request that is
// still running when the device is stopped cannot start them again. identify() and
// startPropertyPolling() start the device (again).

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };

function makeDevice() {
  const device = new MiotDevice('192.0.2.30', 'token', '4242', 'zhimi.fan.za5', 'Fan', noopLogger);
  device.reconnectTimeoutTime = 60000;
  device.pollProperties = async () => {};
  return device;
}

test('a device is started by identify() and by startPropertyPolling()', t => {
  const identified = makeDevice();
  assert.equal(identified.started, false);
  identified.identify(); // the model is known, so this only emits
  assert.equal(identified.started, true);

  const polled = makeDevice();
  t.mock.method(polled, '_connectToDeviceAndPoll', () => {});
  polled.startPropertyPolling();
  assert.equal(polled.started, true);
});

test('stop() clears the polling and a waiting reconnect', () => {
  const device = makeDevice();
  device.identify();
  device._pollDeviceProperties();
  assert.ok(device.updateDevicePropertiesInterval, 'polling');
  device._clearTimeoutAndInterval();
  device._runTimeoutAction(() => assert.fail('the reconnect must not run'));
  assert.ok(device.currentRunningTimeout, 'reconnect waiting');

  device.stop();
  assert.equal(device.started, false);
  assert.equal(device.updateDevicePropertiesInterval, undefined);
  assert.equal(device.currentRunningTimeout, undefined);
});

test('a request that finishes after stop() starts no polling and no reconnect', () => {
  const device = makeDevice();
  device.identify();
  device.stop();
  // what a connection attempt or a failed poll does when it finishes
  device._pollDeviceProperties();
  device._runTimeoutAction(() => assert.fail('the reconnect must not run'));
  assert.equal(device.updateDevicePropertiesInterval, undefined);
  assert.equal(device.currentRunningTimeout, undefined);
});

test('startPropertyPolling() after stop() starts the device again', t => {
  const device = makeDevice();
  device.identify();
  device.stop();
  t.mock.method(device, 'isConnected', () => true);
  t.mock.method(device, '_doInitialPropertiesFetch', async () => true);
  device.startPropertyPolling();
  assert.equal(device.started, true);
  return new Promise(resolve => setImmediate(resolve)).then(() => {
    assert.ok(device.updateDevicePropertiesInterval, 'polling again');
    device.stop();
  });
});
