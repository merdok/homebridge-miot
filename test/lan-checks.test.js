const assert = require('node:assert/strict');
const test = require('node:test');
const EventEmitter = require('events');
const LanChecks = require('../lib/tools/LanChecks');

const IP = '192.0.2.20';

function probeReply({ wildcard = true, subscription = true } = {}) {
  const reply = Buffer.alloc(32);
  reply.writeUInt16BE(0x2131, 0);
  reply.writeUInt16BE(32, 2);
  if (subscription) {
    reply.write('MSUB', 16, 'latin1');
    reply.writeUInt32BE(0xFFFFFFFF, 20);
    reply.write('PUB', 24, 'latin1');
    reply[27] = 1;
    reply[28] = wildcard ? 0xFE : 0x00;
  } else {
    reply.fill(0xFF, 16, 32);
  }
  return reply;
}

// answers: method -> function(params) returning a result or throwing
function stubProtocol({ answers = {}, probe = probeReply() } = {}) {
  const protocol = new EventEmitter();
  protocol.calls = [];
  protocol._socketSend = async (buffer, ip) => {
    protocol.calls.push('probe');
    if (probe) setImmediate(() => protocol.emit('probe', ip, probe));
  };
  protocol.send = async (ip, method, params) => {
    protocol.calls.push(method);
    if (!answers[method]) throw Object.assign(new Error('Method not found.'), { code: -32601 });
    return answers[method](params);
  };
  return protocol;
}

const rejectWith = (message, code) => () => { throw Object.assign(new Error(message), { code }); };

// a device that, like zhimi.airp.cpa4, ignores requests with more than maxPerRequest properties
function propertyDevice({ maxPerRequest = 3, codes = {} } = {}) {
  const requests = [];
  const protocol = stubProtocol({
    answers: {
      get_properties: params => {
        requests.push(params);
        if (params.length > maxPerRequest) throw Object.assign(new Error('Call to device timed out'), { code: 'timeout' });
        return params.map(p => ({ ...p, code: codes[`${p.siid}.${p.piid}`] || 0, value: 1 }));
      }
    }
  });
  return { protocol, requests };
}
const fiveProps = [1, 2, 3, 4, 5].map(piid => ({ siid: 2, piid }));

test('local MIoT reads one property per request and stops at the first value', async () => {
  const { protocol, requests } = propertyDevice({ maxPerRequest: 1, codes: { '2.1': -4001 } });
  const result = await LanChecks.checkLocalMiot(protocol, IP, fiveProps);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.value, { siid: 2, piid: 2, code: 0, value: 1 });
  assert.deepEqual(requests, [[{ siid: 2, piid: 1 }], [{ siid: 2, piid: 2 }]]);
});

test('local MIoT fails when every property returns an error code', async () => {
  const { protocol, requests } = propertyDevice({ codes: { '2.1': -4004, '2.2': -4004 } });
  const result = await LanChecks.checkLocalMiot(protocol, IP, fiveProps.slice(0, 2));
  assert.equal(result.status, 'prop-errors');
  assert.match(result.detail, /-4004/);
  assert.equal(requests.length, 2);
});

test('a device without get_properties is reported as not MIoT', async () => {
  const result = await LanChecks.checkLocalMiot(stubProtocol(), IP, [{ siid: 2, piid: 1 }]);
  assert.equal(result.status, 'no-miot');
});

test('a timeout or user ack timeout means local MIoT does not work', async () => {
  for (const answer of [rejectWith('Call to device timed out', 'timeout'), rejectWith('user ack timeout', -9999)]) {
    const result = await LanChecks.checkLocalMiot(stubProtocol({ answers: { get_properties: answer } }), IP, [{ siid: 2, piid: 1 }]);
    assert.equal(result.status, 'failed');
  }
});

test('the test properties are the first readable ones from the spec, or 2.1 without a spec', () => {
  const spec = {
    properties: {
      a: { siid: 2, piid: 1, access: ['read', 'notify'] },
      b: { siid: 2, piid: 2, access: ['write'] },
      c: { siid: 3, piid: 1, access: ['read'] }
    }
  };
  assert.deepEqual(LanChecks.testProperties(spec, 42), [{ did: '42', siid: 2, piid: 1 }, { did: '42', siid: 3, piid: 1 }]);
  assert.deepEqual(LanChecks.testProperties(null, 42), [{ did: '42', siid: 2, piid: 1 }]);
  assert.deepEqual(LanChecks.testProperties(null, undefined), [{ siid: 2, piid: 1 }], 'no "undefined" did');
  const many = { properties: Object.fromEntries([...Array(9)].map((_, i) => [`p${i}`, { siid: 2, piid: i + 1, access: ['read'] }])) };
  assert.equal(LanChecks.testProperties(many, 42).length, 5);
});

test('a subscription the device accepts is removed again right away', async () => {
  const protocol = stubProtocol({ answers: { 'miIO.sub': () => ({ code: 0 }), 'miIO.unsub': () => ({ code: 0 }) } });
  const result = await LanChecks.checkLanSubscribe(protocol, IP, { virtualDid: '123' });
  assert.equal(result.status, 'supported');
  assert.deepEqual(protocol.calls, ['probe', 'miIO.sub', 'miIO.unsub']);
  assert.equal(protocol.listenerCount('probe'), 0);
});

test('a device without wildcard subscription support gets no miIO.sub', async () => {
  for (const probe of [probeReply({ wildcard: false }), probeReply({ subscription: false })]) {
    const protocol = stubProtocol({ probe });
    const result = await LanChecks.checkLanSubscribe(protocol, IP);
    assert.equal(result.status, 'unsupported');
    assert.deepEqual(protocol.calls, ['probe']);
  }
});

test('a refused or timed out subscription is reported as such', async () => {
  const refused = await LanChecks.checkLanSubscribe(stubProtocol({ answers: { 'miIO.sub': rejectWith('refused', -10) } }), IP);
  assert.equal(refused.status, 'refused');
  assert.match(refused.detail, /-10/);
  const notConfirmed = await LanChecks.checkLanSubscribe(stubProtocol({ answers: { 'miIO.sub': () => ({ code: -1 }) } }), IP);
  assert.equal(notConfirmed.status, 'refused');
  const timedOut = await LanChecks.checkLanSubscribe(stubProtocol({ answers: { 'miIO.sub': rejectWith('timed out', 'timeout') } }), IP);
  assert.equal(timedOut.status, 'timeout');
});

test('no answer to the probe is reported, and probes from other addresses are ignored', async () => {
  const protocol = stubProtocol({ probe: null });
  let probes = 0;
  protocol._socketSend = async () => { probes++; setImmediate(() => protocol.emit('probe', '192.0.2.99', probeReply())); };
  const result = await LanChecks.checkLanSubscribe(protocol, IP, { probeTimeoutMs: 30 });
  assert.equal(result.status, 'no-answer');
  assert.equal(probes, 2, 'probed twice before giving up');
  assert.equal(protocol.listenerCount('probe'), 0);
});

test('a lost probe is sent again', async () => {
  const protocol = stubProtocol({ answers: { 'miIO.sub': () => ({ code: 0 }), 'miIO.unsub': () => ({ code: 0 }) } });
  let probes = 0;
  protocol._socketSend = async (buffer, ip) => { if (++probes > 1) setImmediate(() => protocol.emit('probe', ip, probeReply())); };
  const result = await LanChecks.checkLanSubscribe(protocol, IP, { probeTimeoutMs: 30 });
  assert.equal(result.status, 'supported');
  assert.equal(probes, 2);
});

test('the bundled device class tells whether a model is MiCloud only', () => {
  assert.deepEqual(LanChecks.findBundledDeviceClass('lumi.acpartner.v3'), { module: 'airconditioner', requiresMiCloud: true });
  assert.deepEqual(LanChecks.findBundledDeviceClass('zhimi.fan.za5'), { module: 'fan', requiresMiCloud: false });
  assert.equal(LanChecks.findBundledDeviceClass('does.not.exist'), null);
  assert.equal(LanChecks.findBundledDeviceClass(undefined), null);
});

function deviceStub({ model = 'zhimi.fan.za5', handshakeError = null, infoDid = '4242', ...options } = {}) {
  const protocol = stubProtocol(options);
  protocol.updateDevice = (ip, data) => { protocol.token = data.token; };
  protocol.handshake = async () => { if (handshakeError) throw handshakeError; return true; };
  protocol.getInfo = async () => (infoDid === null ? { model } : { model, did: infoDid });
  protocol.getDevice = () => ({ did: 777 });
  return protocol;
}
const okProps = { get_properties: params => params.map(p => ({ ...p, code: 0, value: 1 })) };
const subOk = { 'miIO.sub': () => ({ code: 0 }), 'miIO.unsub': () => ({ code: 0 }) };
const levels = (result, check) => result.steps.filter(s => s.check === check).map(s => s.level);

test('the device test reports a working local device with LAN push support', async () => {
  const protocol = deviceStub({ answers: { ...okProps, ...subOk } });
  const result = await LanChecks.runDeviceTest(protocol, IP, 'tok');
  assert.equal(result.connected, true);
  assert.equal(protocol.token, 'tok');
  assert.deepEqual(levels(result, 'connection'), ['success']);
  assert.deepEqual(levels(result, 'miot'), ['success']);
  assert.deepEqual(levels(result, 'subscribe'), ['success']);
});

test('the device test stops after a failed connection', async () => {
  const protocol = deviceStub({ handshakeError: new Error('handshake timeout') });
  const result = await LanChecks.runDeviceTest(protocol, IP, 'tok');
  assert.equal(result.connected, false);
  assert.deepEqual(result.steps.map(s => [s.check, s.level]), [['connection', 'error']]);
  assert.match(result.steps[0].text, /handshake timeout/);
  assert.deepEqual(protocol.calls, [], 'no further checks');
});

test('without local MIoT the device test points to MiCloud, and localSubscribe would have no effect', async () => {
  const protocol = deviceStub({ answers: { get_properties: rejectWith('user ack timeout', -9999), ...subOk } });
  const result = await LanChecks.runDeviceTest(protocol, IP, 'tok');
  assert.deepEqual(levels(result, 'miot'), ['error', 'info']);
  assert.match(result.steps.find(s => s.check === 'miot' && s.level === 'info').text, /forceMiCloud/);
  const sub = result.steps.find(s => s.check === 'subscribe');
  assert.equal(sub.level, 'info');
  assert.match(sub.text, /no effect/);
});

test('the device test flags a model marked MiCloud only that works locally', async () => {
  const protocol = deviceStub({ model: 'lumi.acpartner.v3', answers: { ...okProps, ...subOk } });
  const result = await LanChecks.runDeviceTest(protocol, IP, 'tok');
  assert.deepEqual(levels(result, 'miot'), ['success', 'warn']);
  assert.match(result.steps.find(s => s.level === 'warn').text, /report this/);
});

test('the device test uses the spec properties when a spec fetcher is given, and survives a failing one', async () => {
  const spec = { properties: { a: { siid: 3, piid: 4, access: ['read'] } } };
  let requested = null;
  const protocol = deviceStub({ answers: { get_properties: params => { requested = params; return params.map(p => ({ ...p, code: 0, value: 1 })); }, ...subOk } });
  await LanChecks.runDeviceTest(protocol, IP, 'tok', { fetchSpec: async () => spec });
  assert.deepEqual(requested, [{ did: '4242', siid: 3, piid: 4 }]);

  const failing = await LanChecks.runDeviceTest(protocol, IP, 'tok', { fetchSpec: async () => { throw new Error('offline'); } });
  assert.deepEqual(requested, [{ did: '4242', siid: 2, piid: 1 }]);
  assert.deepEqual(levels(failing, 'miot'), ['warn', 'success']);
});

test('without a did in miIO.info the device test uses the did from the handshake (zhimi.airp.cpa4)', async () => {
  let requested = null;
  const protocol = deviceStub({ infoDid: null, answers: { get_properties: params => { requested = params; return params.map(p => ({ ...p, code: 0, value: 1 })); }, ...subOk } });
  const result = await LanChecks.runDeviceTest(protocol, IP, 'tok');
  assert.deepEqual(requested, [{ did: '777', siid: 2, piid: 1 }]);
  assert.deepEqual(levels(result, 'miot'), ['success']);
});

test('a device that drops requests with more than 3 properties (zhimi.airp.cpa4) still passes the local MIoT check', async () => {
  const spec = { properties: Object.fromEntries(fiveProps.map((p, i) => [`p${i}`, { ...p, access: ['read'] }])) };
  const { protocol, requests } = propertyDevice({ maxPerRequest: 3 });
  protocol.updateDevice = () => {};
  protocol.handshake = async () => true;
  protocol.getInfo = async () => ({ model: 'zhimi.airp.cpa4' });
  protocol.getDevice = () => ({ did: 532650759 });
  const original = protocol.send;
  protocol.send = (ip, method, params, options) => (method.startsWith('miIO.') ? Promise.resolve({ code: 0 }) : original(ip, method, params, options));
  const result = await LanChecks.runDeviceTest(protocol, IP, 'tok', { fetchSpec: async () => spec });
  assert.deepEqual(levels(result, 'miot'), ['success']);
  assert.ok(requests.every(request => request.length === 1), 'one property per request');
});

test('the Mi Desk Lamp test checks local miIO and recommends the matching setting', async () => {
  for (const reply of [['on', '20', '4000'], []]) {
    const protocol = deviceStub({ model: 'yeelink.light.lamp1', answers: { get_prop: () => reply, ...subOk } });
    const result = await LanChecks.runDeviceTest(protocol, IP, 'tok');
    assert.equal(protocol.calls[0], 'get_prop');
    assert.equal(protocol.calls.includes('get_properties'), false);
    assert.deepEqual(levels(result, 'miot'), [reply.length ? 'success' : 'error']);
    assert.match(result.steps.find(s => s.check === 'miot').text, /localMiio/);
  }
});
