const fs = require('fs');
const path = require('path');
const Lamp1Miio = require('../modules/light/Lamp1Miio');
const MiioSubscription = require('../protocol/MiioSubscription');

const MODULES_DIR = path.join(__dirname, '../modules');
const MAX_TEST_PROPERTIES = 5;

// The device test behind `miot test` and the Device test in the Homebridge UI, and the
// probe used by `miot subscribe`. Everything takes a MiioProtocol-like object, so it can
// run against a stub in the tests.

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
  // without a known did leave it out, devices answer get_properties without it as well
  const hasDid = did !== undefined && did !== null && did !== '';
  return props.map(prop => (hasDid ? { did: String(did), siid: prop.siid, piid: prop.piid } : { siid: prop.siid, piid: prop.piid }));
}

// Reads properties over LAN, one per request, until one answers with a value. One per
// request because some devices silently drop larger requests (zhimi.airp.cpa4 handles
// at most 3 properties per request). Result status:
//  'ok'          - a property was read
//  'prop-errors' - the device answered, but every property returned an error code
//  'no-miot'     - the device does not know get_properties (an older miIO-only device)
//  'failed'      - no usable answer (timeout, or an error like -9999 user ack timeout)
async function checkLocalMiot(protocol, ip, params, { retries = 1, timeout = 5000 } = {}) {
  const codes = [];
  for (const param of params) {
    let response;
    try {
      response = await protocol.send(ip, 'get_properties', [param], { retries, timeout });
    } catch (err) {
      const code = err && err.code;
      const message = (err && err.message) || JSON.stringify(err);
      if (code === -32601 || /method not found/i.test(message)) {
        return { status: 'no-miot', detail: message };
      }
      return { status: 'failed', detail: `${message}${code !== undefined ? ` (code ${code})` : ''}` };
    }
    const value = Array.isArray(response) ? response[0] : null;
    if (!value) {
      return { status: 'failed', detail: `unexpected response ${JSON.stringify(response)}` };
    }
    if (value.code === 0) {
      return { status: 'ok', value };
    }
    codes.push(value.code);
  }
  return { status: 'prop-errors', detail: `property error code(s) ${[...new Set(codes)].join(', ')}` };
}

// Probes for LAN push support and, if advertised, subscribes and unsubscribes right away.
// Result status: 'no-answer', 'unsupported', 'refused', 'timeout' or 'supported'.
async function checkLanSubscribe(protocol, ip, { virtualDid = MiioSubscription.randomVirtualDid(), probeTimeoutMs = 5000, probeAttempts = 2 } = {}) {
  // UDP: a single lost packet should not decide the result
  let reply = null;
  for (let attempt = 0; attempt < probeAttempts && !reply; attempt++) {
    reply = await probe(protocol, ip, virtualDid, probeTimeoutMs);
  }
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

// Connects to the device and runs all checks. Returns { connected, info, steps }, where
// steps is a list of { check, level, text } with level success, error, warn or info,
// ready to print (CLI) or to show (Homebridge UI).
async function runDeviceTest(protocol, ip, token, { retries, timeout, fetchSpec } = {}) {
  const steps = [];
  const step = (check, level, text) => steps.push({ check, level, text });

  let info;
  try {
    protocol.updateDevice(ip, { token });
    await protocol.handshake(ip);
    info = await protocol.getInfo(ip, { retries: retries === undefined ? 3 : retries, timeout: timeout || 5000 });
    step('connection', 'success', `Connected to ${info.model} at ${ip}. Token and ip are correct.`);
  } catch (err) {
    step('connection', 'error', `Could not connect to the device at ${ip}: ${(err && err.message) || err}. Make sure the ip and token are correct.`);
    return { connected: false, info: null, steps };
  }

  const usesMiCloud = await checkLocalControl(protocol, ip, info, step, { retries, timeout, fetchSpec });
  await reportLanSubscribe(protocol, ip, step, usesMiCloud);
  return { connected: true, info, steps };
}

async function checkLocalControl(protocol, ip, info, step, { retries, timeout, fetchSpec }) {
  if (info.model === 'yeelink.light.lamp1') {
    try {
      const params = [1, 2, 3].map(piid => ({ siid: 2, piid }));
      await Lamp1Miio.read(protocol, ip, params, { retries, timeout });
      step('miot', 'success', 'Local miIO works. Set localMiio to true for this lamp and leave forceMiCloud off.');
      return false;
    } catch (err) {
      step('miot', 'error', `Local miIO failed: ${err.message || err}. Leave localMiio off to use MiCloud.`);
      return true;
    }
  }

  const bundled = findBundledDeviceClass(info.model);

  // local MIoT
  let spec = null;
  if (fetchSpec) {
    try {
      spec = await fetchSpec(info.model);
    } catch (err) {
      step('miot', 'warn', `Could not load the device spec, only reading property 2.1: ${err.message}`);
    }
  }
  // Some devices (e.g. zhimi.airp.cpa4) leave the did out of miIO.info; the handshake header always has it,
  // which is also where the plugin takes it from.
  const handshakeDid = typeof protocol.getDevice === 'function' ? protocol.getDevice(ip).did : undefined;
  const did = info.did || handshakeDid;
  const miot = await checkLocalMiot(protocol, ip, testProperties(spec, did), { retries, timeout });
  if (miot.status === 'ok') {
    step('miot', 'success', `Local MIoT works: read property ${miot.value.siid}.${miot.value.piid} over LAN (value ${JSON.stringify(miot.value.value)}).`);
  } else if (miot.status === 'no-miot') {
    step('miot', 'error', `The device does not support MIoT (${miot.detail}). It is probably an older miIO device, which homebridge-miot does not support.`);
  } else {
    step('miot', 'error', `Local MIoT does not work: ${miot.detail}. The device can probably only be controlled through MiCloud.`);
  }

  if (bundled && bundled.requiresMiCloud) {
    if (miot.status === 'ok') {
      step('miot', 'warn', `homebridge-miot marks ${info.model} as MiCloud only, but local MIoT works for this device. Please report this in an issue so the device class can be updated.`);
    } else {
      step('miot', 'info', `homebridge-miot already marks ${info.model} as MiCloud only and uses MiCloud for it automatically. Add your MiCloud credentials to the device config.`);
    }
  } else if (miot.status !== 'ok' && miot.status !== 'no-miot') {
    step('miot', 'info', 'To use the device with homebridge-miot, add your MiCloud credentials to the device config and set forceMiCloud.');
  }

  return miot.status === 'failed' || miot.status === 'prop-errors' || (bundled && bundled.requiresMiCloud);
}

async function reportLanSubscribe(protocol, ip, step, usesMiCloud) {
  const sub = await checkLanSubscribe(protocol, ip);
  if (sub.status === 'supported' && usesMiCloud) {
    step('subscribe', 'info', 'The device accepts LAN push subscriptions, but homebridge-miot connects to it through MiCloud, so localSubscribe would have no effect.');
  } else if (sub.status === 'supported') {
    step('subscribe', 'success', 'LAN push updates are supported: the device accepted the subscription (removed again right away). You can enable localSubscribe for this device.');
  } else if (sub.status === 'no-answer') {
    step('subscribe', 'warn', 'The device did not answer the identity probe, so LAN push support is unknown. Try again.');
  } else if (sub.status === 'timeout') {
    step('subscribe', 'warn', 'The subscription request timed out, so LAN push support is unknown. Try again.');
  } else if (sub.status === 'refused') {
    step('subscribe', 'info', `LAN push updates are not supported: the device refused the subscription (${sub.detail}). Polling works as usual.`);
  } else {
    step('subscribe', 'info', `LAN push updates are not supported (${sub.detail}). Polling works as usual.`);
  }
}

module.exports = { probe, testProperties, checkLocalMiot, checkLanSubscribe, findBundledDeviceClass, runDeviceTest };
