const assert = require('node:assert/strict');
const test = require('node:test');

const Errors = require('../lib/utils/Errors.js');
const Events = require('../lib/constants/Events.js');
const MiotConnection = require('../lib/protocol/MiotConnection.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');

// The connection connects again after a failure, every reconnect interval, until it works or is
// stopped. The device starts its polling once it is connected.

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };
const flush = () => new Promise(resolve => setImmediate(resolve));

// a connection whose connect fails `failures` times and then works
function makeConnection(t, failures) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const connection = new MiotConnection('192.0.2.80', 'token', '4242', 'Fan', noopLogger);
  const attempts = [];
  connection.connect = async () => {
    attempts.push(Date.now());
    if (attempts.length <= failures) throw new Error('Call to device timed out');
  };
  return { connection, attempts };
}

test('a failed connect is tried again every reconnect interval until it works', async t => {
  const { connection, attempts } = makeConnection(t, 2);
  let result = null;
  connection.connectWithRetry().then(r => { result = r; });
  await flush();
  assert.equal(attempts.length, 1, 'the first attempt right away');

  t.mock.timers.tick(connection.getReconnectInterval() - 1);
  await flush();
  assert.equal(attempts.length, 1, 'not before the interval');
  t.mock.timers.tick(1);
  await flush();
  assert.equal(attempts.length, 2);
  t.mock.timers.tick(connection.getReconnectInterval());
  await flush();
  assert.equal(attempts.length, 3);
  assert.equal(result, true);
});

test('with wait the first attempt comes after one interval', async t => {
  const { connection, attempts } = makeConnection(t, 0);
  const done = connection.connectWithRetry({ wait: true });
  await flush();
  assert.equal(attempts.length, 0);
  t.mock.timers.tick(connection.getReconnectInterval());
  assert.equal(await done, true);
  assert.equal(attempts.length, 1);
});

test('stopRetrying ends the retries', async t => {
  const { connection, attempts } = makeConnection(t, Infinity);
  const done = connection.connectWithRetry();
  await flush();
  connection.stopRetrying();
  assert.equal(await done, false);
  t.mock.timers.tick(10 * connection.getReconnectInterval());
  await flush();
  assert.equal(attempts.length, 1);
});

test('a newer connectWithRetry replaces the running one', async t => {
  const { connection, attempts } = makeConnection(t, 1);
  const first = connection.connectWithRetry();
  await flush();
  const second = connection.connectWithRetry();
  assert.equal(await first, false, 'the waiting one gives up');
  assert.equal(await second, true);
  assert.equal(attempts.length, 2);
});

test('errors a retry cannot fix are thrown without a retry', async t => {
  const { connection } = makeConnection(t, 0);
  connection.connect = async () => { throw new Errors.MissingDeviceId('Fan'); };
  connection._waitBeforeRetry = async () => assert.fail('not retried');
  await assert.rejects(() => connection.connectWithRetry(), Errors.MissingDeviceId);
});

test('a failure while partly connected drops the connection, and the device reports it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const md = new MiotDevice('192.0.2.80', 'token', '4242', 'zhimi.fan.za5', 'Fan', noopLogger);
  let disconnected = 0;
  md.on(Events.MIOT_DEVICE_DISCONNECTED, () => disconnected++);
  md.connection._connectToLocalDevice = async () => {
    md.connection.localConnected = true;
    throw new Error('setup failed');
  };
  md.connection._waitBeforeRetry = async () => false;
  assert.equal(await md.connection.connectWithRetry(), false);
  assert.equal(md.isConnected(), false);
  assert.equal(disconnected, 1);
});

test('the device polls once connected, and stop() ends the retries', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const md = new MiotDevice('192.0.2.80', 'token', '4242', 'zhimi.fan.za5', 'Fan', noopLogger);
  let attempts = 0;
  let works = false;
  md.connection._connectToLocalDevice = async () => {
    attempts++;
    if (!works) throw new Error('Call to device timed out');
    md.connection.localConnected = true;
  };
  let polling = 0;
  md._startPropertyPolling = () => { polling++; };

  md.startPropertyPolling();
  await flush();
  works = true;
  t.mock.timers.tick(md.connection.getReconnectInterval());
  await flush();
  assert.equal(attempts, 2);
  assert.equal(polling, 1, 'polling starts after the retry');

  md.connection.disconnect();
  works = false;
  md._connectToDeviceAndPoll({ wait: true });
  await flush();
  md.stop();
  t.mock.timers.tick(10 * md.connection.getReconnectInterval());
  await flush();
  assert.equal(attempts, 2, 'no attempt after stop()');
  assert.equal(polling, 1);
});

// a started device that is connected locally; connects counts the local connects
function makeStartedDevice(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const md = new MiotDevice('192.0.2.80', 'token', '4242', 'zhimi.fan.za5', 'Fan', noopLogger);
  const counts = { connects: 0, polling: 0 };
  md.connection._connectToLocalDevice = async () => { counts.connects++; md.connection.localConnected = true; };
  md._startPropertyPolling = () => { counts.polling++; };
  md.started = true;
  md.connection.localConnected = true;
  return { md, counts };
}

test('after failed polls the device reconnects one interval later and polls again', async t => {
  const { md, counts } = makeStartedDevice(t);
  md._reconnectAndRestartPolling();
  assert.equal(md.isConnected(), false, 'disconnected');
  await flush();
  assert.equal(counts.connects, 0, 'not right away');
  t.mock.timers.tick(md.connection.getReconnectInterval());
  await flush();
  assert.equal(counts.connects, 1);
  assert.equal(counts.polling, 1);
});

test('a poll that fails after stop() does not reconnect', async t => {
  const { md, counts } = makeStartedDevice(t);
  md.stop();
  md._reconnectAndRestartPolling();
  t.mock.timers.tick(10 * md.connection.getReconnectInterval());
  await flush();
  assert.equal(counts.connects, 0);
  assert.equal(counts.polling, 0);
});

test('a connect that fails after stopRetrying() logs nothing and waits for no retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const warnings = [];
  const connection = new MiotConnection('192.0.2.80', 'token', '4242', 'Fan', { ...noopLogger, warn: msg => warnings.push(msg) });
  let fail;
  connection.connect = () => new Promise((resolve, reject) => { fail = reject; });
  const done = connection.connectWithRetry();
  await flush();
  connection.stopRetrying(); // e.g. Homebridge shuts down while the device is being connected
  fail(new Error('Call to device timed out'));
  assert.equal(await done, false);
  assert.deepEqual(warnings, []);
  assert.equal(connection.retryTimeout, undefined, 'no retry timer');
});
