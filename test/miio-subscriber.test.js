const assert = require('node:assert/strict');
const test = require('node:test');
const EventEmitter = require('events');

const MiioSubscriber = require('../lib/protocol/miio/MiioSubscriber.js');
const MiioSubscription = require('../lib/protocol/miio/MiioSubscription.js');

const IP = '192.0.2.10';

function probeReply({ wildcard = true, timestamp = 0xFFFFFFFF, subscription = true } = {}) {
  const reply = Buffer.alloc(32);
  reply.writeUInt16BE(0x2131, 0);
  reply.writeUInt16BE(32, 2);
  reply.writeBigUInt64BE(4242n, 4);
  reply.writeUInt32BE(100, 12);
  if (subscription) {
    reply.write('MSUB', 16, 'latin1');
    reply.writeUInt32BE(timestamp, 20);
    reply.write('PUB', 24, 'latin1');
    reply[27] = 1;
    reply[28] = wildcard ? 0xFE : 0x00;
  } else {
    reply.fill(0xFF, 16, 32);
  }
  return reply;
}

// Plays the device side: answers probes with its current subscription timestamp and
// accepts miIO.sub (storing the timestamp), like the zhimi.fan.za5 does.
function fakeProtocol({ wildcard = true, subscription = true } = {}) {
  const protocol = new EventEmitter();
  protocol.calls = [];
  protocol.acks = [];
  protocol.deviceTimestamp = 0xFFFFFFFF;
  protocol.answerProbes = true;
  protocol.subResult = { code: 0 };
  protocol.subError = null;
  protocol._socketSend = async (buffer, ip) => {
    protocol.calls.push(['probe', ip]);
    if (protocol.answerProbes) {
      setImmediate(() => protocol.emit('probe', ip, probeReply({ wildcard, subscription, timestamp: protocol.deviceTimestamp })));
    }
  };
  protocol.send = async (ip, method, params) => {
    protocol.calls.push([method, params]);
    if (method === 'miIO.sub') {
      if (protocol.subError) throw protocol.subError;
      if (protocol.subResult && protocol.subResult.code === 0) protocol.deviceTimestamp = params.update_ts;
      return protocol.subResult;
    }
    return { code: 0 };
  };
  protocol.acknowledge = async (ip, id) => { protocol.acks.push(id); };
  return protocol;
}

function makeLogger() {
  const logs = [];
  const logger = {};
  for (const level of ['info', 'warn', 'error', 'debug', 'deepDebug']) logger[level] = msg => logs.push({ level, msg });
  return { logger, logs, infos: () => logs.filter(l => l.level === 'info').map(l => l.msg) };
}

function makeSubscriber(protocol, logger, options = {}) {
  return new MiioSubscriber(protocol, logger, { getIp: () => IP, virtualDid: '12345', keepAliveMs: 60000, probeTimeoutMs: 50, rebootDelayMs: 5, ...options });
}

const settle = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
const methods = protocol => protocol.calls.map(call => call[0]);

test('a device with wildcard support is subscribed and reported once', async () => {
  const protocol = fakeProtocol();
  const { logger, infos } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle();
  assert.deepEqual(methods(protocol), ['probe', 'miIO.sub']);
  assert.deepEqual(protocol.calls[1][1], MiioSubscription.subscribeParams('12345', protocol.calls[1][1].update_ts));
  assert.equal(subscriber.isSubscribed(), true);
  assert.deepEqual(infos(), ['LAN push updates enabled.']);
  subscriber.stop();
});

test('a device without wildcard support is left on polling for the session', async () => {
  const protocol = fakeProtocol({ wildcard: false });
  const { logger, infos } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle();
  assert.deepEqual(methods(protocol), ['probe'], 'no miIO.sub is sent');
  assert.deepEqual(infos(), ['This device does not support LAN push updates; using polling only.']);
  subscriber.start(); // e.g. after a reconnect
  await settle();
  assert.deepEqual(methods(protocol), ['probe'], 'not probed again this session');
  assert.equal(infos().length, 1);
});

test('a device that advertises no subscription at all is treated as unsupported', async () => {
  const protocol = fakeProtocol({ subscription: false });
  const { logger, infos } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle();
  assert.deepEqual(methods(protocol), ['probe']);
  assert.match(infos()[0], /does not support LAN push updates/);
});

test('a device that refuses miIO.sub (like the cpa4, code -10) is left on polling', async () => {
  const protocol = fakeProtocol();
  protocol.subError = Object.assign(new Error('refused'), { code: -10 });
  const { logger, infos } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle();
  assert.equal(subscriber.isSubscribed(), false);
  assert.match(infos()[0], /refused the LAN push subscription.*code -10.*polling only/);
  assert.equal(subscriber.running, false);
});

test('a subscription request that times out is retried on the next probe', async () => {
  const protocol = fakeProtocol();
  protocol.subError = Object.assign(new Error('Call to device timed out'), { code: 'timeout' });
  const { logger, infos } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle();
  assert.equal(subscriber.running, true, 'still running');
  assert.equal(infos().length, 0);
  protocol.subError = null;
  await subscriber._tick();
  assert.equal(subscriber.isSubscribed(), true);
  subscriber.stop();
});

test('the keep-alive probe resubscribes only when the device lost the subscription', async () => {
  const protocol = fakeProtocol();
  const { logger } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle();
  await subscriber._tick(); // same timestamp: nothing to do
  assert.deepEqual(methods(protocol), ['probe', 'miIO.sub', 'probe']);
  protocol.deviceTimestamp = 0xFFFFFFFF; // e.g. after a reboot
  await subscriber._tick();
  assert.deepEqual(methods(protocol), ['probe', 'miIO.sub', 'probe', 'probe', 'miIO.sub']);
  assert.equal(subscriber.isSubscribed(), true);
  subscriber.stop();
});

test('no answer to a probe keeps the subscriber running', async () => {
  const protocol = fakeProtocol();
  protocol.answerProbes = false;
  const { logger, infos } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle(80);
  assert.equal(subscriber.running, true);
  assert.equal(infos().length, 0);
  subscriber.stop();
});

test('pushes are acknowledged, deduplicated and dispatched', async () => {
  const protocol = fakeProtocol();
  const { logger } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  const properties = [];
  const events = [];
  subscriber.on('properties', params => properties.push(params));
  subscriber.on('event', params => events.push(params));
  subscriber.start();
  await settle();

  const change = { id: 11, method: 'properties_changed', params: [{ siid: 2, piid: 1, value: true }] };
  protocol.emit('push', IP, change);
  protocol.emit('push', IP, change); // retransmission
  protocol.emit('push', IP, { id: 12, method: 'event_occured', params: { siid: 6, eiid: 2, arguments: [] } });
  protocol.emit('push', IP, { id: 13, method: 'props', params: { ota_progress: 50 } });
  protocol.emit('push', '192.0.2.99', { id: 14, method: 'properties_changed', params: [{ siid: 2, piid: 1, value: false }] });

  assert.deepEqual(properties, [change.params]);
  assert.deepEqual(events, [{ siid: 6, eiid: 2, arguments: [] }]);
  assert.deepEqual(protocol.acks, [11, 11, 12, 13], 'every push from the device is acknowledged, even duplicates and ignored methods');
  subscriber.stop();
});

test('a reboot push renews the subscription shortly afterwards', async () => {
  const protocol = fakeProtocol();
  const { logger } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle();
  protocol.deviceTimestamp = 0xFFFFFFFF; // the reboot cleared it
  protocol.emit('push', IP, { id: 21, method: 'event.miio_reboot', params: {} });
  assert.equal(subscriber.isSubscribed(), false);
  await settle();
  assert.equal(subscriber.isSubscribed(), true);
  assert.equal(methods(protocol).filter(m => m === 'miIO.sub').length, 2);
  subscriber.stop();
});

test('stop unsubscribes only when asked, and stops listening', async () => {
  const protocol = fakeProtocol();
  const { logger } = makeLogger();
  const subscriber = makeSubscriber(protocol, logger);
  subscriber.start();
  await settle();
  const subscribedTimestamp = subscriber.subscribedTimestamp;

  subscriber.stop();
  assert.equal(methods(protocol).includes('miIO.unsub'), false);
  assert.equal(protocol.listenerCount('push'), 0);
  assert.equal(protocol.listenerCount('probe'), 0);

  subscriber.start();
  await settle();
  const renewed = subscriber.subscribedTimestamp;
  subscriber.stop({ unsubscribe: true });
  const unsub = protocol.calls.find(call => call[0] === 'miIO.unsub');
  assert.ok(unsub, 'miIO.unsub sent');
  assert.equal(unsub[1].update_ts, renewed);
  assert.ok(renewed >= subscribedTimestamp);
});

test('the virtual did is stable per seed and differs between devices', () => {
  assert.equal(MiioSubscription.virtualDidFor('homebridge-miot:1'), MiioSubscription.virtualDidFor('homebridge-miot:1'));
  assert.notEqual(MiioSubscription.virtualDidFor('homebridge-miot:1'), MiioSubscription.virtualDidFor('homebridge-miot:2'));
  assert.match(MiioSubscription.virtualDidFor('x'), /^\d+$/);
});
