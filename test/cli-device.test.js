const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const dgram = require('node:dgram');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

// Runs the real `miot` commands against a fake miIO device on 127.0.0.1, so a dependency
// update that breaks argument parsing, the protocol helper or the output shows up here.
// The CLI always talks to port 54321, so all device tests live in this one file and run
// one after another.

const CLI = path.join(__dirname, '..', 'cli', 'index.js');
const IP = '127.0.0.1';
const TOKEN = '00112233445566778899aabbccddeeff';
const DID = 4242;

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'miot-cli-device-test-'));
const ENV = { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config'), APPDATA: HOME, LOCALAPPDATA: HOME, FORCE_COLOR: '0' };

// A minimal miIO device: answers handshakes, identity probes and encrypted requests,
// and records the requests it gets.
class FakeDevice {
  constructor() {
    const token = Buffer.from(TOKEN, 'hex');
    this.token = token;
    this.key = crypto.createHash('md5').update(token).digest();
    this.iv = crypto.createHash('md5').update(this.key).update(token).digest();
    this.requests = [];
    this.subscriptionTimestamp = 0;
    this.model = 'zhimi.fan.za5';
    this.legacyProps = null;
    this.legacyDropGetProperties = false;
    this.socket = dgram.createSocket('udp4');
    this.socket.on('message', (msg, remote) => this._onMessage(msg, remote));
  }

  start() {
    return new Promise((resolve, reject) => {
      this.socket.once('error', reject);
      this.socket.bind(54321, IP, resolve);
    });
  }

  stop() {
    return new Promise(resolve => this.socket.close(resolve));
  }

  methods() {
    return this.requests.map(request => request.method);
  }

  _stamp() {
    return Math.floor(Date.now() / 1000) - 1700000000;
  }

  _header(length) {
    const header = Buffer.alloc(32);
    header.writeUInt16BE(0x2131, 0);
    header.writeUInt16BE(length, 2);
    header.writeUInt32BE(DID, 8);
    header.writeUInt32BE(this._stamp(), 12);
    return header;
  }

  _encrypt(payload) {
    const cipher = crypto.createCipheriv('aes-128-cbc', this.key, this.iv);
    const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payload))), cipher.final()]);
    const header = this._header(32 + encrypted.length);
    crypto.createHash('md5').update(header.subarray(0, 16)).update(this.token).update(encrypted).digest().copy(header, 16);
    return Buffer.concat([header, encrypted]);
  }

  _onMessage(msg, remote) {
    const reply = buffer => this.socket.send(buffer, remote.port, remote.address);
    const send = payload => reply(this._encrypt(payload));
    if (msg.length === 32) {
      // a handshake, or an identity probe (MDID) that asks for the subscription state
      const header = this._header(32);
      if (msg.toString('latin1', 16, 20) === 'MDID') {
        header.write('MSUB', 16, 'latin1');
        header.writeUInt32BE(this.subscriptionTimestamp, 20);
        header.write('PUB', 24, 'latin1');
        header[27] = 1;
        header[28] = 0xFE;
      } else {
        header.fill(0xFF, 16, 32);
      }
      return reply(header);
    }
    const decipher = crypto.createDecipheriv('aes-128-cbc', this.key, this.iv);
    const request = JSON.parse(Buffer.concat([decipher.update(msg.subarray(32)), decipher.final()]).toString());
    if (request.method === undefined) return; // an acknowledgement of a push
    this.requests.push(request);
    const { id, method, params } = request;
    if (method === 'miIO.info') return send({ id, result: { model: this.model, did: String(DID), fw_ver: '1.0.0' } });
    if (method === 'get_properties') {
      if (this.legacyDropGetProperties) {
        return; // silently drop request, like real yeelink.light.color3 firmware
      }
      if (this.legacyProps) {
        return send({ id, error: { code: -32601, message: 'Method not found.' } });
      }
      return send({ id, result: params.map(p => ({ siid: p.siid, piid: p.piid, code: 0, value: true })) });
    }
    if (method === 'get_prop' && this.legacyProps) return send({ id, result: this.legacyProps });
    if (method === 'set_properties') return send({ id, result: params.map(p => ({ siid: p.siid, piid: p.piid, code: 0 })) });
    if (method === 'action') return send({ id, result: { code: 0, out: [] } });
    if (method === 'miIO.sub') {
      this.subscriptionTimestamp = params.update_ts;
      send({ id, result: { code: 0 } });
      // push a property change and an event, like a real device after subscribing
      setTimeout(() => send({ id: 9001, method: 'properties_changed', params: [{ did: String(DID), siid: 2, piid: 1, value: false }] }), 200);
      setTimeout(() => send({ id: 9002, method: 'event_occured', params: { did: String(DID), siid: 6, eiid: 2, arguments: [] } }), 400);
      return;
    }
    if (method === 'miIO.unsub') return send({ id, result: { code: 0 } });
    return send({ id, result: ['ok'] });
  }
}

function runCli(args, env = ENV) {
  return new Promise(resolve => {
    execFile(process.execPath, [CLI, ...args], { env, timeout: 40000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code ?? 1) : 0, out: `${stdout}${stderr}` });
    });
  });
}

const device = new FakeDevice();
test.before(() => device.start());
test.after(async () => {
  await device.stop();
  fs.rmSync(HOME, { recursive: true, force: true });
});
test.beforeEach(() => {
  device.requests = [];
  device.model = 'zhimi.fan.za5';
  device.legacyProps = null;
  device.legacyDropGetProperties = false;
});

const noCrash = out => assert.doesNotMatch(out, /TypeError|ReferenceError|Cannot find module|Unhandled/, out);

test('miot test connects and runs the local MIoT and LAN push checks', async () => {
  const { out } = await runCli(['test', IP, '-t', TOKEN, '--no-spec']);
  noCrash(out);
  assert.match(out, /Connected to zhimi\.fan\.za5 at 127\.0\.0\.1/);
  assert.match(out, /Local MIoT works: read property 2\.1/);
  assert.match(out, /LAN push updates are supported/);
  assert.deepEqual(device.methods(), ['miIO.info', 'get_properties', 'miIO.sub', 'miIO.unsub']);
});

test('miot get-prop reads a property', async () => {
  const { out } = await runCli(['get-prop', IP, '2.1', '-t', TOKEN]);
  noCrash(out);
  assert.match(out, /Got property value -> true/);
  assert.deepEqual(device.requests[0].params, [{ siid: 2, piid: 1 }]);
});

test('miot set-prop sends booleans and numbers with their real type', async () => {
  let { out } = await runCli(['set-prop', IP, '2.1', 'false', '-t', TOKEN]);
  noCrash(out);
  assert.equal(device.requests.at(-1).method, 'set_properties');
  assert.strictEqual(device.requests.at(-1).params[0].value, false);
  ({ out } = await runCli(['set-prop', IP, '2.2', '42', '-t', TOKEN]));
  noCrash(out);
  assert.strictEqual(device.requests.at(-1).params[0].value, 42);
});

test('miot send passes the method and the JSON params through', async () => {
  const { out } = await runCli(['send', IP, 'get_properties', '[{"siid":3,"piid":7}]', '-t', TOKEN]);
  noCrash(out);
  assert.match(out, /Response from device -> .*"siid":3,"piid":7/);
  assert.equal(device.requests.at(-1).method, 'get_properties');
  assert.deepEqual(device.requests.at(-1).params, [{ siid: 3, piid: 7 }]);
});

test('miot action executes an action by siid.aiid', async () => {
  const { out } = await runCli(['action', IP, '2.3', '-t', TOKEN]);
  noCrash(out);
  assert.match(out, /Successfully executed the action/);
  const request = device.requests.at(-1);
  assert.equal(request.method, 'action');
  assert.equal(request.params.siid, 2);
  assert.equal(request.params.aiid, 3);
});

test('a stored token is used when no --token is given', async () => {
  let { out } = await runCli(['get-prop', IP, '2.1']);
  assert.match(out, /No stored token/);
  assert.equal(device.requests.length, 0);

  ({ out } = await runCli(['tokens', 'update', IP, TOKEN]));
  noCrash(out);
  ({ out } = await runCli(['tokens', 'show', IP]));
  assert.ok(out.includes(TOKEN), out);

  ({ out } = await runCli(['get-prop', IP, '2.1']));
  assert.match(out, /Got property value -> true/);
});

test('miot subscribe prints the pushes and unsubscribes at the end', async () => {
  const { out } = await runCli(['subscribe', IP, '-t', TOKEN, '-D', '2', '--no-spec']);
  noCrash(out);
  assert.match(out, /Subscribed/);
  assert.match(out, /property\s+2\.1 = false/);
  assert.match(out, /event\s+6\.2/);
  assert.match(out, /Received 1 property change\(s\), 1 event\(s\)/);
  assert.ok(device.methods().includes('miIO.unsub'), 'unsubscribed');
});

test('miot device checks the connection, local MIoT, the plugin setup and LAN push updates', async () => {
  const { code, out } = await runCli(['device', IP, '-t', TOKEN, '--wait', '20']);
  noCrash(out);
  assert.match(out, /Connection\n.*Connected to zhimi\.fan\.za5 at 127\.0\.0\.1\. Token and ip are correct\./);
  assert.match(out, /Local MIoT\n.*Local MIoT works/);
  assert.match(out, /Plugin\n {2}Model:/, 'the plugin section shows the device');
  assert.match(out, /LAN push updates\n.*LAN push updates are supported/);
  assert.match(out, /You can enable localSubscribe for this device\./, 'the config name without its backticks');
  assert.equal(code, 0, out);
  assert.match(out, /Model: +zhimi\.fan\.za5/);
  assert.match(out, /Name: +Smartmi Standing Fan 3/);
  assert.match(out, /Device id: +4242/);
  assert.match(out, /Firmware: +1\.0\.0/);
  assert.match(out, /Device class: +a device class for this model \(ZhimiFanZa5\)/);
  assert.match(out, /Connection: +local network/);
  assert.match(out, /fan:on \(2\.1\): true/);
  assert.match(out, /custom-service:button-press \(6\.1\): not requested/);
  assert.match(out, /Properties \(19 readable, 3 not requested by the plugin\):/);
  assert.match(out, /The device works with the plugin: a device class for this model \(ZhimiFanZa5\), 16 properties read\./);
  assert.ok(device.methods().includes('get_properties'), 'the properties were read');
  assert.equal(device.methods().filter(method => method === 'miIO.sub').length, 1, 'only the LAN push check subscribes, not the plugin');
  assert.ok(device.methods().includes('miIO.unsub'), 'and unsubscribes again');
});

test('miot device reports a device that does not answer', async () => {
  const { code, out } = await runCli(['device', '127.0.0.2', '-t', TOKEN, '--retries', '0', '--timeout', '1000']);
  noCrash(out);
  assert.equal(code, 1, out);
  assert.match(out, /Could not connect to the device at 127\.0\.0\.2: .*Make sure the ip and token are correct\./);
  assert.doesNotMatch(out, /Plugin/, 'no plugin setup without a connection');
});

test('miot device checks a legacy miIO bulb only when --legacy-local-control is passed', async t => {
  const legacyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'miot-cli-legacy-test-'));
  t.after(() => fs.rmSync(legacyHome, { recursive: true, force: true }));
  const legacyEnv = { ...process.env, HOME: legacyHome, XDG_CONFIG_HOME: path.join(legacyHome, '.config'), APPDATA: legacyHome, LOCALAPPDATA: legacyHome, FORCE_COLOR: '0' };

  device.model = 'yeelink.light.color3';
  device.legacyProps = ['on', '80', '4000', '16711680', '2'];

  const disabled = await runCli(['device', IP, '-t', TOKEN, '--wait', '20'], legacyEnv);
  noCrash(disabled.out);
  assert.equal(disabled.code, 1, disabled.out);
  assert.doesNotMatch(disabled.out, /Plugin/, 'no plugin setup without --legacy-local-control');

  device.requests = [];
  const enabled = await runCli(['device', IP, '-t', TOKEN, '--wait', '20', '--legacy-local-control'], legacyEnv);
  noCrash(enabled.out);
  assert.equal(enabled.code, 0, enabled.out);
  assert.match(enabled.out, /Model: +yeelink\.light\.color3/);
  assert.match(enabled.out, /Device class: +a device class for this model \(YeelinkLightColor3\)/);
  assert.match(enabled.out, /Connection: +local network/);
  assert.match(enabled.out, /light:on \(2\.1\): true/);
  assert.match(enabled.out, /light:brightness \(2\.2\): 80/);
  assert.match(enabled.out, /light:color-temperature \(2\.3\): 4000/);
  assert.match(enabled.out, /light:color \(2\.4\): 16711680/);
  assert.match(enabled.out, /light:mode \(2\.5\): 2/);
  assert.match(enabled.out, /The device works with the plugin: a device class for this model \(YeelinkLightColor3\), 5 properties read\./);
  assert.ok(device.methods().includes('get_prop'), 'legacy get_prop was called');
});

test('miot device --legacy-local-control works when get_properties silently times out', async t => {
  const legacyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'miot-cli-legacy-timeout-'));
  t.after(() => fs.rmSync(legacyHome, { recursive: true, force: true }));
  const legacyEnv = { ...process.env, HOME: legacyHome, XDG_CONFIG_HOME: path.join(legacyHome, '.config'), APPDATA: legacyHome, LOCALAPPDATA: legacyHome, FORCE_COLOR: '0' };

  device.model = 'yeelink.light.color3';
  device.legacyProps = ['on', '80', '4000', '16711680', '2'];
  device.legacyDropGetProperties = true;

  const enabled = await runCli(['device', IP, '-t', TOKEN, '--retries', '0', '--timeout', '500', '--wait', '10', '--legacy-local-control'], legacyEnv);
  noCrash(enabled.out);
  assert.equal(enabled.code, 0, enabled.out);
  assert.match(enabled.out, /Model: +yeelink\.light\.color3/);
  assert.match(enabled.out, /Device class: +a device class for this model \(YeelinkLightColor3\)/);
  assert.match(enabled.out, /Connection: +local network/);
  assert.match(enabled.out, /light:on \(2\.1\): true/);
  assert.match(enabled.out, /light:brightness \(2\.2\): 80/);
  assert.match(enabled.out, /light:color-temperature \(2\.3\): 4000/);
  assert.match(enabled.out, /light:color \(2\.4\): 16711680/);
  assert.match(enabled.out, /light:mode \(2\.5\): 2/);
  assert.match(enabled.out, /The device works with the plugin: a device class for this model \(YeelinkLightColor3\), 5 properties read\./);
  // Only the initial LanChecks probe calls get_properties (before the plugin setup miIO.info);
  // runDeviceCheck uses get_prop directly without touching get_properties.
  const methods = device.methods();
  const lastGetProperties = methods.lastIndexOf('get_properties');
  const firstGetProp = methods.indexOf('get_prop');
  assert.ok(firstGetProp > lastGetProperties, `expected get_prop after get_properties, got: ${methods.join(', ')}`);
  assert.equal(methods.filter(m => m === 'get_prop').length, 1);
});

test('miot device --cloud needs a MiCloud session from miot cloud login', async () => {
  const { code, out } = await runCli(['device', IP, '-t', TOKEN, '--cloud']);
  noCrash(out);
  assert.equal(code, 1, out);
  assert.match(out, /No MiCloud session found \(cli\)! Log in first with miot cloud login\./);
  assert.equal(device.requests.length, 0, 'nothing sent to the device');
});

test('miot cloud login without credentials explains how to log in', async () => {
  const { code, out } = await runCli(['cloud', 'login']);
  noCrash(out);
  assert.doesNotMatch(out, /ENOENT/);
  assert.equal(code, 1, out);
  assert.match(out, /No MiCloud credentials given and no credentials file found at \.\/micloudlogin\.json!/);
  assert.match(out, /miot cloud login --qr/);
});
