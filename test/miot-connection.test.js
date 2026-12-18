const assert = require('node:assert/strict');
const test = require('node:test');

const Constants = require('../lib/constants/Constants.js');
const Events = require('../lib/constants/Events.js');
const MiCloud = require('../lib/protocol/micloud/MiCloud.js');
const MiotConnection = require('../lib/protocol/MiotConnection.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');

// MiotDevice reaches the device through its MiotConnection: the connection connects the chosen way
// and sends the requests, the device knows the spec and the properties.

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };
const LOCAL_INFO = { model: 'zhimi.fan.za5', fw_ver: '2.1.0' };

// a device whose local network answers with LOCAL_INFO
function localDevice(model = 'zhimi.fan.za5') {
  const md = new MiotDevice('192.0.2.80', 'token', '4242', model, 'Fan', noopLogger);
  md.connection.miioProtocol = {
    updateDevice() {},
    async handshake() { return true; },
    async getInfo() { return LOCAL_INFO; },
    getDevice() { return { did: 4242, deviceInfo: LOCAL_INFO }; }
  };
  return md;
}

test('the device reports connected every time its connection connects', async () => {
  const md = localDevice();
  let connected = 0;
  md.on(Events.MIOT_DEVICE_CONNECTED, device => { assert.equal(device, md); connected++; });
  await md.connect();
  assert.equal(connected, 1);
  assert.equal(md.isConnectedToLocalDevice(), true);
  await md.connect();
  assert.equal(connected, 1, 'already connected');

  md.connection.disconnect();
  await md.connect();
  assert.equal(connected, 2, 'connected again');
});

test('a different model than the configured one is only noted', async () => {
  const md = localDevice('zhimi.fan.za4');
  const debug = [];
  md.logger = md.connection.logger = { ...noopLogger, debug: msg => debug.push(msg) };
  await md.connect();
  assert.ok(debug.some(msg => /Found device model zhimi.fan.za5 does not match specified model zhimi.fan.za4/.test(msg)));
});

test('the model comes from the way the device is connected, the configured one until then', async () => {
  const md = localDevice('zhimi.fan.za4');
  md.connection.getDeviceInfo = () => ({});
  assert.equal(md.getModel(), 'zhimi.fan.za4');
  md.connection.getDeviceInfo = () => LOCAL_INFO;
  assert.equal(md.getModel(), 'zhimi.fan.za5');

  md.connection.shouldUseMiCloud = () => true;
  md.connection.miCloudDeviceInfo = { model: 'zhimi.fan.v3' };
  assert.equal(md.getModel(), 'zhimi.fan.v3', 'over the MiCloud the MiCloud model, not the local one');
});

test('a MiCloud request never takes longer than one poll', t => {
  t.mock.method(MiCloud.prototype, 'setRequestTimeout');
  const md = new MiotDevice('192.0.2.80', 'token', '4242', 'zhimi.fan.za5', 'Fan', noopLogger);
  md.setMiCloudConfig({ device: { timeout: 60000 } });
  md.setPollingInterval(8000);
  md.connection._ensureMiCloudClient();
  assert.deepEqual(MiCloud.prototype.setRequestTimeout.mock.calls.map(c => c.arguments[0]), [8000]);

  const fresh = new MiotConnection('192.0.2.80', 'token', '4242', 'Fan', noopLogger);
  assert.equal(fresh.miCloudTimeoutLimit, Constants.DEFAULT_POLLING_INTERVAL);
});

test('destroy() stops the device for good and closes its socket', () => {
  const md = localDevice();
  let closed = 0;
  md.connection.miioProtocol.destroy = () => { closed++; };
  md.started = true;
  md.destroy();
  assert.equal(md.isStarted(), false);
  assert.equal(closed, 1);
});
