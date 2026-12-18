const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const MiCloud = require('../lib/protocol/micloud/MiCloud.js');
const { MiotNameResolver } = require('../lib/utils/MiotNameResolver.js');
const { runDeviceReport } = require('../lib/tools/DeviceCheck.js');

// `miot device --cloud`: the device is set up like the plugin does, through the MiCloud with the
// given session (the one of miot cloud login). Only the MiCloud requests are faked here; the
// device class, the MiotDevice and its MiCloud connection are the real ones.

const SESSION = { ssecurity: 'c2VjdXJpdHk=', userId: '1', serviceToken: 'token', loggedInAt: '2026-12-18' };
const quietLog = { info() {}, debug() {} };

async function cloudReport(t, { deviceId = '4242', online = true, handshakeDid = 4242 } = {}) {
  const storagePath = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-device-cloud-'));
  t.after(() => fs.rm(storagePath, { recursive: true, force: true }));
  t.mock.method(MiotNameResolver, 'create', async () => new MiotNameResolver());
  const cloud = { countries: [], tokens: [], gets: 0 };
  t.mock.method(MiCloud.prototype, 'login', async () => assert.fail('no login, the session is used'));
  t.mock.method(MiCloud.prototype, 'setCountry', function (country) { cloud.countries.push(country); this.country = country; });
  t.mock.method(MiCloud.prototype, 'getDevice', async function (did) {
    cloud.tokens.push(this.serviceToken);
    return { did, model: 'zhimi.fan.za5', name: 'Fan', isOnline: online, extra: { fw_version: '2.1.0' } };
  });
  t.mock.method(MiCloud.prototype, 'miotGetProps', async params => {
    cloud.gets++;
    return params.map(param => ({ ...param, code: 0, value: true }));
  });
  const protocol = {
    handshakes: 0,
    updateDevice() {},
    async handshake() { this.handshakes++; },
    getDevice() { return { did: handshakeDid }; }
  };
  const result = await runDeviceReport({
    protocol, ip: '192.0.2.70', token: 'ab'.repeat(16), storagePath, log: quietLog, timeoutMs: 5000,
    miCloud: { session: SESSION, country: 'de', deviceId }
  });
  return { result, cloud, protocol };
}

test('the device is set up through the MiCloud with the given session', async t => {
  const { result, cloud, protocol } = await cloudReport(t);
  assert.equal(result.ok, true, JSON.stringify(result.steps));
  assert.deepEqual(result.steps.map(step => step.check), ['connection', 'plugin']);
  assert.equal(result.steps[0].text, 'Connected to zhimi.fan.za5 through the MiCloud (country de, device id 4242).');
  assert.match(result.steps[1].text, /^The device works with the plugin: a device class for this model \(ZhimiFanZa5\), \d+ properties read\.$/);
  assert.equal(result.info.transport, 'cloud');
  assert.ok(result.properties.some(property => property.read && property.value === true), 'values read through the MiCloud');
  assert.ok(cloud.gets > 0);
  assert.deepEqual(cloud.tokens, ['token'], 'the session of the CLI');
  assert.ok(cloud.countries.includes('de'));
  assert.equal(protocol.handshakes, 0, 'nothing over the local network with a given device id');
});

test('without a device id it is read from the handshake', async t => {
  const { result, protocol } = await cloudReport(t, { deviceId: null, handshakeDid: 777 });
  assert.equal(protocol.handshakes, 1);
  assert.match(result.steps[0].text, /device id 777\)\.$/);
});

test('a device id that cannot be read is reported', async t => {
  const { result } = await cloudReport(t, { deviceId: null, handshakeDid: null });
  assert.equal(result.ok, false);
  assert.deepEqual(result.steps, [{ check: 'connection', level: 'error', text: 'Could not read the device id from the device at 192.0.2.70. Pass it with the --did option.' }]);
});

test('an offline device is reported with the warning of the plugin', async t => {
  const { result } = await cloudReport(t, { online: false });
  assert.ok(result.steps.some(step => step.check === 'plugin' && step.level === 'warn' && /is not online/.test(step.text)), JSON.stringify(result.steps));
});
