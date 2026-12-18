const assert = require('node:assert/strict');
const test = require('node:test');

const MiotConnection = require('../lib/protocol/MiotConnection.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const Errors = require('../lib/utils/Errors.js');

const MINUTE = 60 * 1000;

// A MiotDevice without its constructor (as in miio-discovery.test.js), with a
// recording logger, a controllable clock and no real reconnect timers. Its connection is a real
// MiotConnection that is not connected.
function makeDevice() {
  const logs = [];
  const record = level => msg => logs.push({ level, msg: String(msg) });
  const logger = { info: record('info'), warn: record('warn'), error: record('error'), debug: record('debug'), deepDebug() {} };
  const connection = new MiotConnection('192.0.2.1', 'test-token', '123', 'Test Device', logger);
  const device = Object.create(MiotDevice.prototype);
  Object.assign(device, {
    connection,
    reconnectTimeoutTime: 40000,
    logger,
    emit() {},
    _runTimeoutAction() {}
  });
  let clock = 0;
  device._now = () => clock;
  const at = ms => { clock = ms; };
  const warns = () => logs.filter(l => l.level === 'warn').map(l => l.msg);
  const infos = () => logs.filter(l => l.level === 'info').map(l => l.msg);
  const fail = err => device._handleConnectionError(err, 'connection', () => {});
  return { device, connection, logs, at, warns, infos, fail };
}

test('first recoverable failure warns once with the reason and the retry interval', () => {
  const { fail, warns } = makeDevice();
  fail(new Error('Could not connect to device, handshake timeout'));
  assert.deepEqual(warns(), ['Cannot connect to the device: Could not connect to device, handshake timeout. Retrying every 40s.']);
});

test('later failures stay at debug until 10 minutes pass, then remind', () => {
  const { fail, warns, at, logs } = makeDevice();
  const err = new Error('Call to device timed out');
  at(0); fail(err);
  at(40 * 1000); fail(err);
  at(80 * 1000); fail(err);
  assert.equal(warns().length, 1);
  assert.ok(logs.some(l => l.level === 'debug' && /Retrying in 40 seconds/.test(l.msg)), 'existing debug retry line is kept');
  at(10 * MINUTE); fail(err);
  assert.equal(warns().length, 2);
  assert.equal(warns()[1], 'Still cannot connect to the device (4 attempts, 10 min): Call to device timed out. HomeKit shows it as No Response.');
  at(10 * MINUTE + 40 * 1000); fail(err);
  assert.equal(warns().length, 2);
});

test('recovery logs attempts and elapsed time and resets the streak', () => {
  const { device, fail, warns, infos, at } = makeDevice();
  const err = new Error('Call to device timed out');
  at(0); fail(err); fail(err); fail(err);
  at(2 * MINUTE);
  device._reportConnectionRestored();
  assert.deepEqual(infos(), ['Connection restored after 3 failed attempts (2 min).']);
  assert.equal(device.connectionFailure, null);
  fail(err);
  assert.equal(warns().length, 2);
  assert.match(warns()[1], /^Cannot connect to the device: /);
});

test('a single failed attempt uses the singular in the restore line', () => {
  const { device, fail, infos, at } = makeDevice();
  at(0); fail(new Error('x'));
  at(45 * 1000);
  device._reportConnectionRestored();
  assert.deepEqual(infos(), ['Connection restored after 1 failed attempt (45 s).']);
});

test('no restore line when the first connection succeeds', () => {
  const { device, logs } = makeDevice();
  device._reportConnectionRestored();
  assert.deepEqual(logs.filter(l => l.level === 'info' || l.level === 'warn'), []);
});

test('non-recoverable errors keep their error lines and start no streak', () => {
  const { device, fail, warns, logs } = makeDevice();
  fail(new Errors.MissingDeviceId('Test Device'));
  assert.deepEqual(warns(), []);
  assert.ok(logs.some(l => l.level === 'error' && /Stopping connection! Missing or invalid required information!/.test(l.msg)));
  assert.ok(!device.connectionFailure);
});

test('errors without a message use their string form', () => {
  const { fail, warns } = makeDevice();
  fail('boom');
  assert.match(warns()[0], /^Cannot connect to the device: boom\. /);
});

test('_formatDuration covers seconds, minutes, hours and clock jumps', () => {
  const { device } = makeDevice();
  assert.equal(device._formatDuration(45000), '45 s');
  assert.equal(device._formatDuration(720000), '12 min');
  assert.equal(device._formatDuration(7500000), '2 h 5 min');
  assert.equal(device._formatDuration(-5000), '0 s');
});

test('connect-and-poll reports recovery after a successful connection', async () => {
  const { device, infos, at } = makeDevice();
  device.connection._connectToLocalDevice = async () => {};
  Object.assign(device, {
    _startPropertyPolling() {},
    connectionFailure: { attempts: 2, firstAt: 0, lastReportAt: 0 }
  });
  at(80 * 1000);
  await device._connectToDeviceAndPoll();
  assert.deepEqual(infos(), ['Connection restored after 2 failed attempts (1 min).']);
});

test('device identify reports recovery after a successful connection', async () => {
  const { device, infos, at } = makeDevice();
  device.connection._connectToLocalDevice = async () => {};
  device._identfiyDeviceInternal = async () => {};
  Object.assign(device, {
    connectionFailure: { attempts: 1, firstAt: 0, lastReportAt: 0 }
  });
  at(30 * 1000);
  await device._identifyDevice();
  assert.deepEqual(infos(), ['Connection restored after 1 failed attempt (30 s).']);
});

// ----- hints by failure phase, discovery fallback, startup message -----

const fs = require('node:fs');
const path = require('node:path');
const discovery = require('../lib/protocol/miio/MiioDiscovery.js');

// Local connection stubs as in miio-discovery.test.js, on the connection of makeDevice().
function makeLocalDevice() {
  const ctx = makeDevice();
  Object.assign(ctx.connection, {
    async _localDeviceSetup() {},
    miioProtocol: { updateDevice() {}, async handshake() {}, getDevice() { return { did: 123 }; } },
    async _getLocalDeviceInfo() { return { model: 'xiaomi.airp.cpa4' }; }
  });
  return ctx;
}

async function connectError(connection) {
  try {
    await connection._connectToLocalDevice();
  } catch (err) {
    return err;
  }
  assert.fail('expected the connection to fail');
}

test('a handshake timeout is tagged and gets the network hint', async () => {
  const { connection, fail, warns } = makeLocalDevice();
  connection.miioProtocol.handshake = async () => { throw new Error('Could not connect to device, handshake timeout'); };
  const err = await connectError(connection);
  assert.equal(err.miotConnectPhase, 'handshake');
  fail(err);
  assert.equal(warns()[0], 'Cannot connect to the device: Could not connect to device, handshake timeout. The device is not answering on UDP port 54321 — check the ip, that Homebridge and the device are on the same network, and firewall rules. Retrying every 40s.');
});

test('a failure after the handshake gets the token hint', async () => {
  const { connection, fail, warns } = makeLocalDevice();
  connection._getLocalDeviceInfo = async () => { throw new Error('Call to device timed out'); };
  const err = await connectError(connection);
  assert.equal(err.miotConnectPhase, 'info');
  fail(err);
  assert.match(warns()[0], /The device answered but rejected the request — the token is probably wrong \(it changes when the device is re-paired or reset\)\. Retrying every 40s\.$/);
});

test('a timeout after a skipped handshake gets the network hint, not the token hint', async () => {
  // handshake() resolves false when the device answered in the last 120 s, e.g. a
  // reconnect shortly after a working device dropped off the network.
  const { connection, fail, warns } = makeLocalDevice();
  connection.miioProtocol.handshake = async () => false;
  connection._getLocalDeviceInfo = async () => { throw new Error('Call to device timed out'); };
  const err = await connectError(connection);
  assert.equal(err.miotConnectPhase, 'unanswered');
  fail(err);
  assert.match(warns()[0], /The device is not answering on UDP port 54321/);
  assert.doesNotMatch(warns()[0], /token/);
});

test('MiioProtocol.handshake resolves true when it ran and false when it was skipped', async () => {
  const MiioProtocol = require('../lib/protocol/miio/MiioProtocol.js');
  const protocol = new MiioProtocol({ debug() {}, deepDebug() {} });
  try {
    protocol._handshake = async () => {};
    const performed = protocol.handshake('192.0.2.1');
    protocol._onHandshake('192.0.2.1');
    assert.equal(await performed, true);
    protocol.getDevice('192.0.2.1')._serverStampTime = Date.now();
    assert.equal(await protocol.handshake('192.0.2.1'), false);
  } finally {
    protocol.destroy();
  }
});

test('a different device at the address gets the identity hint', async () => {
  const { connection, fail, warns } = makeLocalDevice();
  connection.localDiscovery = true;
  connection.miioProtocol.getDevice = () => ({ did: 999 });
  const original = discovery.discoverAddress;
  discovery.discoverAddress = async () => '192.0.2.99';
  try {
    const err = await connectError(connection);
    assert.equal(err.miotConnectPhase, 'identity');
    fail(err);
  } finally {
    discovery.discoverAddress = original;
  }
  assert.match(warns()[0], /Another device answered at this address — check the ip and deviceId\. Retrying every 40s\.$/);
});

test('MiCloud failures get the MiCloud hint', () => {
  const { device, fail, warns } = makeDevice();
  device.connection.shouldUseMiCloud = () => true;
  fail(new Error('Login failed'));
  assert.equal(warns()[0], 'Cannot connect to the device: Login failed. Check the MiCloud credentials and country, and that the device is online in Xiaomi Home. Retrying every 40s.');
});

test('unknown local errors get no hint and no double space', () => {
  const { device, fail, warns } = makeDevice();
  device.connection.shouldUseMiCloud = () => false;
  fail(new Error('weird'));
  assert.equal(warns()[0], 'Cannot connect to the device: weird. Retrying every 40s.');
});

test('discovery fallback is reported once until a failure streak recovers', async t => {
  t.mock.method(discovery, 'discoverAddress', async () => { throw new Error('timed out'); });
  const { device, connection, infos, fail } = makeLocalDevice();
  connection.localDiscovery = true;
  const line = 'Local discovery did not find the device on this network; using the last known ip 192.0.2.1.';
  await connection._connectToLocalDevice();
  connection.localConnected = false;
  await connection._connectToLocalDevice();
  assert.equal(infos().filter(m => m === line).length, 1);
  fail(new Error('Call to device timed out'));
  device._reportConnectionRestored();
  connection.localConnected = false;
  await connection._connectToLocalDevice();
  assert.equal(infos().filter(m => m === line).length, 2);
});

test('startup message no longer claims success', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
  assert.ok(index.includes('Accessory ready. Connecting to the device...'));
  assert.ok(!index.includes('Everything looks good!'));
});

// ----- final review fixes -----

test('a missing error or an error object without a message gives a readable reason', () => {
  const a = makeDevice();
  a.fail(undefined);
  assert.match(a.warns()[0], /^Cannot connect to the device: unknown error\. /);
  const b = makeDevice();
  b.fail({ code: -5001 });
  assert.match(b.warns()[0], /^Cannot connect to the device: \{"code":-5001\}\. /);
});

test('elapsed time uses a monotonic clock, not the wall clock', t => {
  t.mock.method(performance, 'now', () => 1234);
  t.mock.method(Date, 'now', () => 99999999);
  const device = Object.create(MiotDevice.prototype);
  assert.equal(device._now(), 1234);
});

test('the discovery fallback line names the last known ip', async t => {
  t.mock.method(discovery, 'discoverAddress', async () => { throw new Error('timed out'); });
  const { connection, infos } = makeLocalDevice();
  connection.localDiscovery = true;
  await connection._connectToLocalDevice();
  assert.ok(infos().includes('Local discovery did not find the device on this network; using the last known ip 192.0.2.1.'));
});

test('_formatDuration rounds before choosing the unit', () => {
  const { device } = makeDevice();
  assert.equal(device._formatDuration(59600), '1 min');
  assert.equal(device._formatDuration(59 * 60 * 1000 + 50 * 1000), '1 h 0 min');
  assert.equal(device._formatDuration(60 * 60 * 1000 + 59 * 60 * 1000 + 40 * 1000), '2 h 0 min');
});
