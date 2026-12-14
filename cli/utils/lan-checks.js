const fs = require('fs');
const path = require('path');
const MiioSubscription = require('../../lib/protocol/MiioSubscription');

const MODULES_DIR = path.join(__dirname, '../../lib/modules');
const MAX_TEST_PROPERTIES = 5;

// Checks used by `miot test` (and the probe by `miot subscribe`). They only take a
// MiioProtocol-like object, so they can run against a stub in the tests.

// Sends the identity probe and resolves with the parsed reply, or null without an answer.
function probe(protocol, ip, virtualDid, timeoutMs = 5000) {
  return new Promise(resolve => {
    const onProbe = (address, buffer) => {
      if (address !== ip) return;
      const reply = MiioSubscription.parseProbeReply(buffer);
      if (reply) finish(reply);
    };
    const finish = reply => {
      clearTimeout(timer);
      protocol.removeListener('probe', onProbe);
      resolve(reply);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    protocol.on('probe', onProbe);
    Promise.resolve(protocol._socketSend(MiioSubscription.buildIdentityProbe(virtualDid), ip)).catch(() => {});
  });
}

// The readable properties to test local MIoT with, as get_properties params.
// Without a spec, fall back to 2.1, which is the main property on most devices.
function testProperties(spec, did) {
  const readable = Object.values((spec && spec.properties) || {})
    .filter(prop => Array.isArray(prop.access) && prop.access.includes('read'))
    .slice(0, MAX_TEST_PROPERTIES);
  const props = readable.length ? readable : [{ siid: 2, piid: 1 }];
  return props.map(prop => ({ did: String(did), siid: prop.siid, piid: prop.piid }));
}

// Reads a few properties over LAN. Result status:
//  'ok'          - at least one property was read
//  'prop-errors' - the device answered, but every property returned an error code
//  'no-miot'     - the device does not know get_properties (an older miIO-only device)
//  'failed'      - no usable answer (timeout, or an error like -9999 user ack timeout)
async function checkLocalMiot(protocol, ip, params, { retries = 1, timeout = 5000 } = {}) {
  try {
    const response = await protocol.send(ip, 'get_properties', params, { retries, timeout });
    if (!Array.isArray(response)) {
      return { status: 'failed', detail: `unexpected response ${JSON.stringify(response)}` };
    }
    const ok = response.filter(value => value && value.code === 0);
    if (ok.length > 0) {
      return { status: 'ok', read: ok.length, requested: params.length, values: ok };
    }
    const codes = [...new Set(response.map(value => value && value.code))];
    return { status: 'prop-errors', detail: `property error code(s) ${codes.join(', ')}` };
  } catch (err) {
    const code = err && err.code;
    const message = (err && err.message) || JSON.stringify(err);
    if (code === -32601 || /method not found/i.test(message)) {
      return { status: 'no-miot', detail: message };
    }
    return { status: 'failed', detail: `${message}${code !== undefined ? ` (code ${code})` : ''}` };
  }
}

// Probes for LAN push support and, if advertised, subscribes and unsubscribes right away.
// Result status: 'no-answer', 'unsupported', 'refused', 'timeout' or 'supported'.
async function checkLanSubscribe(protocol, ip, { virtualDid = MiioSubscription.randomVirtualDid(), probeTimeoutMs = 5000 } = {}) {
  const reply = await probe(protocol, ip, virtualDid, probeTimeoutMs);
  if (!reply) return { status: 'no-answer' };
  if (!reply.subscription || !reply.subscription.wildcard) {
    return { status: 'unsupported', detail: reply.subscription ? 'no wildcard subscription' : 'no subscription in the probe reply' };
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const params = MiioSubscription.subscribeParams(virtualDid, timestamp);
  try {
    const result = await protocol.send(ip, 'miIO.sub', params, { retries: 1, timeout: 5000 });
    if (!result || result.code !== 0) {
      return { status: 'refused', detail: `response ${JSON.stringify(result)}` };
    }
  } catch (err) {
    if (err && err.code === 'timeout') return { status: 'timeout' };
    return { status: 'refused', detail: `${(err && err.message) || JSON.stringify(err)}${err && err.code !== undefined ? ` (code ${err.code})` : ''}` };
  }
  try {
    await protocol.send(ip, 'miIO.unsub', params, { retries: 1, timeout: 5000 });
  } catch (err) {
    // the subscription expires on its own, nothing else to do
  }
  return { status: 'supported' };
}

// The bundled device class for a model, and whether it forces MiCloud.
// Returns null when the plugin has no dedicated class for the model.
function findBundledDeviceClass(model, modulesDir = MODULES_DIR) {
  if (!model) return null;
  for (const devModule of fs.readdirSync(modulesDir)) {
    const file = path.join(modulesDir, devModule, 'devices', `${model}.js`);
    if (!fs.existsSync(file)) continue;
    const deviceClass = require(file);
    const requiresMiCloud = typeof deviceClass.prototype.requiresMiCloud === 'function' && deviceClass.prototype.requiresMiCloud() === true;
    return { module: devModule, requiresMiCloud };
  }
  return null;
}

module.exports = { probe, testProperties, checkLocalMiot, checkLanSubscribe, findBundledDeviceClass };
