const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// Outside lib/protocol a MiotDevice is only used through its public methods: no private methods,
// no fields, no events emitted on its behalf, and no direct use of its connection, the miIO
// protocol or the MiCloud client. Device specific logic uses executeMethod / miotSend instead.
// Only the CLI tools (cli/, lib/tools/) talk to the miIO protocol and the MiCloud directly, with
// their own clients.

const ROOT = path.join(__dirname, '..');
const PROTOCOL_DIR = path.join(ROOT, 'lib', 'protocol');

const RULES = [
  { name: 'a private MiotDevice method or field', pattern: /[mM]iotDevice(?:\(\))?\._\w/ },
  { name: 'an event emitted on a MiotDevice', pattern: /[mM]iotDevice(?:\(\))?\.emit\(/ },
  { name: 'a MiotDevice field', pattern: /[mM]iotDevice(?:\(\))?\.(?!js\b)[a-zA-Z]\w*\b(?!\s*\()/ },
  { name: 'the miIO protocol or MiCloud client of another object', pattern: /(?<!this)\.(?:miioProtocol|miCloud)\b/, skip: ['cli/', 'lib/tools/'] }
];

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return file === PROTOCOL_DIR ? [] : sourceFiles(file);
    return entry.name.endsWith('.js') ? [file] : [];
  });
}

// the code of a line without its comment
function code(line) {
  return line.replace(/(^|[^:'"`])\/\/.*$/, '$1').replace(/^\s*\*.*$/, '');
}

function violations(file) {
  const relative = path.relative(ROOT, file).split(path.sep).join('/');
  const rules = RULES.filter(rule => !(rule.skip || []).some(dir => relative.startsWith(dir)));
  return fs.readFileSync(file, 'utf8').split('\n').flatMap((line, index) => rules
    .filter(rule => rule.pattern.test(code(line)))
    .map(rule => `${relative}:${index + 1} uses ${rule.name}: ${line.trim()}`));
}

test('outside lib/protocol a MiotDevice is only used through its public methods', () => {
  const files = [...sourceFiles(path.join(ROOT, 'lib')), ...sourceFiles(path.join(ROOT, 'cli')), path.join(ROOT, 'index.js')];
  assert.ok(files.length > 100, 'the source files are found');
  assert.deepEqual(files.flatMap(violations), []);
});

test('the rules catch the old workarounds', () => {
  const caught = line => RULES.some(rule => rule.pattern.test(code(line)));
  assert.equal(caught('this.getMiotDevice()._sendLocalMiot(\'get_status\', []);'), true);
  assert.equal(caught('miotDevice.emit(Events.MIOT_DEVICE_ACTION_EXECUTED, action);'), true);
  assert.equal(caught('const ip = miotDevice.ip;'), true);
  assert.equal(caught('miotDevice.connection.miCloud.miotAction(param);'), true);
  assert.equal(caught('return md.miioProtocol.send(ip, method, params);'), true);

  assert.equal(caught('await this.getMiotDevice().executeMethod(\'get_status\', []);'), false);
  assert.equal(caught('this.miCloud = new MiCloud(this.logger); // a tool with its own client'), false);
  assert.equal(caught('// miotDevice._old() is gone'), false);
  assert.equal(caught('const MiotDevice = require(\'../protocol/MiotDevice.js\');'), false);
});
