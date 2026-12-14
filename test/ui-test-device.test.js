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
