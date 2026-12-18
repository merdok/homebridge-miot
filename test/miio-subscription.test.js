const assert = require('node:assert/strict');
const test = require('node:test');

const MiioSubscription = require('../lib/protocol/miio/MiioSubscription.js');
const MiioProtocol = require('../lib/protocol/miio/MiioProtocol.js');

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };

test('the identity probe is a 32-byte hello carrying MDID and the virtual did', () => {
  const probe = MiioSubscription.buildIdentityProbe('1234605616436508552');
  assert.equal(probe.length, 32);
  assert.equal(probe.toString('hex', 0, 4), '21310020');
  assert.equal(probe.toString('hex', 4, 16), 'ff'.repeat(12));
  assert.equal(probe.toString('latin1', 16, 20), 'MDID');
  assert.equal(probe.readBigUInt64BE(20).toString(), '1234605616436508552');
  assert.equal(probe.toString('hex', 28, 32), '00000000');
});

test('random virtual dids are non-zero 64-bit decimal strings', () => {
  const did = MiioSubscription.randomVirtualDid();
  assert.match(did, /^\d+$/);
  assert.ok(BigInt(did) > 0n && BigInt(did) < 2n ** 64n);
});

function probeReply({ subscription } = {}) {
  const reply = Buffer.alloc(32);
  reply.writeUInt16BE(0x2131, 0);
  reply.writeUInt16BE(32, 2);
  reply.writeBigUInt64BE(123456789n, 4);
  reply.writeUInt32BE(5000, 12);
  if (subscription) {
    reply.write('MSUB', 16, 'latin1');
    reply.writeUInt32BE(subscription.timestamp, 20);
    reply.write('PUB', 24, 'latin1');
    reply[27] = subscription.type;
    reply[28] = subscription.wildcard ? 0xFE : 0x00;
  } else {
    reply.fill(0xFF, 16, 32);
  }
  return reply;
}

test('a probe reply advertising subscriptions is parsed', () => {
  const reply = MiioSubscription.parseProbeReply(probeReply({ subscription: { timestamp: 1700000000, type: 1, wildcard: true } }));
  assert.deepEqual(reply, { did: '123456789', stamp: 5000, subscription: { timestamp: 1700000000, type: 1, wildcard: true } });
});

test('a plain hello reply has no subscription info', () => {
  const reply = MiioSubscription.parseProbeReply(probeReply());
  assert.equal(reply.did, '123456789');
  assert.equal(reply.subscription, null);
});

test('anything that is not a 32-byte miIO packet is not a probe reply', () => {
  assert.equal(MiioSubscription.parseProbeReply(Buffer.alloc(48)), null);
  assert.equal(MiioSubscription.parseProbeReply(Buffer.alloc(32)), null);
  assert.equal(MiioSubscription.parseProbeReply('nope'), null);
});

test('subscribe params match the miIO.sub request shape', () => {
  assert.deepEqual(MiioSubscription.subscribeParams(42, 1700000000), { version: '2.0', did: '42', update_ts: 1700000000, sub_method: '.' });
});

test('a device push is emitted and does not settle a pending request with the same id', () => {
  const protocol = new MiioProtocol(noopLogger);
  try {
    const device = protocol.getDevice('192.0.2.1');
    let settled = false;
    device._promises.set(7, { resolve: () => { settled = true; }, reject: () => { settled = true; } });
    const pushes = [];
    protocol.on('push', (address, msg) => pushes.push([address, msg]));

    const push = { id: 7, method: 'event_occured', params: { siid: 2, eiid: 1, arguments: [{ piid: 1, value: 3 }] } };
    protocol._onData('192.0.2.1', Buffer.from(JSON.stringify(push)));

    assert.deepEqual(pushes, [['192.0.2.1', push]]);
    assert.equal(settled, false, 'the pending request with id 7 is untouched');
    assert.ok(device._promises.has(7));

    // a normal reply still resolves the request
    protocol._onData('192.0.2.1', Buffer.from(JSON.stringify({ id: 7, result: ['ok'] })));
    assert.equal(settled, true);
  } finally {
    protocol.destroy();
  }
});

test('a reply that echoes the method still resolves its request', () => {
  const protocol = new MiioProtocol(noopLogger);
  try {
    const device = protocol.getDevice('192.0.2.1');
    let resolved = null;
    device._promises.set(3, { resolve: value => { resolved = value; }, reject: () => {} });
    let pushed = false;
    protocol.on('push', () => { pushed = true; });
    protocol._onData('192.0.2.1', Buffer.from(JSON.stringify({ id: 3, method: 'get_properties', result: [{ code: 0 }] })));
    assert.deepEqual(resolved, [{ code: 0 }]);
    assert.equal(pushed, false);
  } finally {
    protocol.destroy();
  }
});

test('acknowledge sends the push id back with result code 0', async () => {
  const protocol = new MiioProtocol(noopLogger);
  try {
    const sent = [];
    protocol._send = async (address, json) => { sent.push([address, json]); };
    await protocol.acknowledge('192.0.2.1', 42);
    assert.deepEqual(sent, [['192.0.2.1', { id: 42, result: { code: 0 } }]]);
  } finally {
    protocol.destroy();
  }
});
