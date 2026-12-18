const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('path');

// Load homebridge-ui/server.js with a stand-in for the Homebridge UI base class, to
// call the /test-device handler without the Homebridge UI.
function loadUiServer() {
  const handlers = {};
  const utilsPath = require.resolve('@homebridge/plugin-ui-utils');
  const previous = require.cache[utilsPath];
  require.cache[utilsPath] = {
    id: utilsPath, filename: utilsPath, loaded: true,
    exports: { HomebridgePluginUiServer: class { onRequest(route, handler) { handlers[route] = handler; } ready() {} } }
  };
  const serverPath = path.join(__dirname, '../homebridge-ui/server.js');
  delete require.cache[serverPath];
  try {
    require(serverPath);
  } finally {
    if (previous) require.cache[utilsPath] = previous; else delete require.cache[utilsPath];
  }
  return handlers;
}

test('the UI device test rejects a missing ip or a malformed token without contacting a device', async () => {
  const handlers = loadUiServer();
  assert.equal(typeof handlers['/test-device'], 'function');
  assert.match((await handlers['/test-device']({ token: '0'.repeat(32) })).error, /ip address/);
  assert.match((await handlers['/test-device']({ ip: '192.0.2.1', token: 'abc' })).error, /token/);
  assert.match((await handlers['/test-device']({ ip: 'not an ip', token: '0'.repeat(32) })).error, /ip address/);
});

test('the UI device test returns the steps of the device report and closes its socket', async t => {
  const os = require('node:os');
  const DeviceCheck = require('../lib/tools/DeviceCheck.js');
  const MiioProtocol = require('../lib/protocol/miio/MiioProtocol.js');
  const steps = [{ check: 'connection', level: 'success', text: 'Connected' }, { check: 'plugin', level: 'success', text: 'works' }];
  const reportRun = t.mock.method(DeviceCheck, 'runDeviceReport', async () => ({ ok: true, info: { model: 'zhimi.fan.za5' }, properties: [], steps }));
  const destroyed = t.mock.method(MiioProtocol.prototype, 'destroy');
  const handlers = loadUiServer();

  const result = await handlers['/test-device']({ ip: '192.0.2.1', token: 'ab'.repeat(16) });
  assert.deepEqual(result, { success: true, steps });
  const [options] = reportRun.mock.calls[0].arguments;
  assert.equal(options.ip, '192.0.2.1');
  assert.ok(options.protocol instanceof MiioProtocol, 'its own miIO protocol');
  assert.ok(options.storagePath.startsWith(os.tmpdir()), 'not the storage of the running plugin');
  assert.equal(destroyed.mock.callCount(), 1, 'the socket is closed');
});
