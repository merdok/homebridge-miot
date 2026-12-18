const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');
const Errors = require('../lib/utils/Errors.js');

// Silent logger so the tests don't spam output.
const noopLogger = {
  info() {},
  warn() {},
  error() {},
  debug() {},
  deepDebug() {},
  table() {}
};

// Build a MiotDevice wired for a healthy LOCAL connection (no MiCloud) with a stubbed miioProtocol.
// `sendImpl` lets each test decide how the local get_properties call behaves.
function makeLocalDevice(sendImpl) {
  const device = new MiotDevice('192.168.0.10', 'token', 'device-id', 'test.model.v1', 'Test Device', noopLogger);
  device.localConnected = true;
  device.miCloudDisabled = true; // ensure shouldUseMiCloud() is false -> local path
  device.miioProtocol = {
    send: (ip, command, params) => sendImpl(ip, command, params),
    getDevice: () => ({ deviceInfo: { model: 'test.model.v1' } })
  };
  return device;
}

// The local property requests return the answer of the device unchanged and pass its errors on.

test('non-robot device returns the raw local property response unchanged', async () => {
  const expected = [{ did: 'p1', value: 1 }];
  const device = makeLocalDevice(() => expected);
  const result = await device.getMiotProperties([{ did: 'p1' }]);
  assert.deepEqual(result, expected);
});

test('non-robot device propagates local get_properties errors (no swallow, no fallback)', async () => {
  const device = makeLocalDevice(() => {
    throw new Error('local timeout');
  });
  await assert.rejects(() => device.getMiotProperties([{ did: 'p1' }]), /local timeout/);
});

test('a device that does not know get_properties makes the polling unsupported, a timeout does not', async () => {
  const unknown = makeLocalDevice(() => { throw { code: -32601, message: 'Method not found' }; });
  unknown.addPropertyByString('fan:on', '{"siid":2,"piid":1,"type":"urn:x:property:on:1:x:1","description":"On","format":"bool","access":["read"]}');
  await assert.rejects(() => unknown.requestPropertyChunk(['fan:on']), Errors.UnsupportedLocalMiotPropertyPolling);

  const slow = makeLocalDevice(() => { throw new Error('local timeout'); });
  slow.addPropertyByString('fan:on', '{"siid":2,"piid":1,"type":"urn:x:property:on:1:x:1","description":"On","format":"bool","access":["read"]}');
  await assert.rejects(() => slow.requestPropertyChunk(['fan:on']), /local timeout/);
});
