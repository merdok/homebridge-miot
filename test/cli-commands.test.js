const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

// Guards the CLI against dependency updates (yargs, chalk, env-paths, ...): every command
// module loads with the shape yargs needs, and the real `miot` binary starts and wires up
// every command, including the nested cloud and tokens commands.

const CLI = path.join(__dirname, '..', 'cli', 'index.js');
const COMMANDS_DIR = path.join(__dirname, '..', 'cli', 'commands');

// the CLI stores tokens and the MiCloud session in the user config folder (env-paths);
// point it at a temporary folder, for this process and for the spawned CLI processes
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'miot-cli-test-'));
const ENV = { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config'), APPDATA: HOME, LOCALAPPDATA: HOME, FORCE_COLOR: '0' };
Object.assign(process.env, { HOME: ENV.HOME, XDG_CONFIG_HOME: ENV.XDG_CONFIG_HOME, APPDATA: ENV.APPDATA, LOCALAPPDATA: ENV.LOCALAPPDATA });
test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));

function runCli(args) {
  return new Promise(resolve => {
    execFile(process.execPath, [CLI, ...args], { env: ENV, timeout: 20000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code ?? 1) : 0, out: `${stdout}${stderr}` });
    });
  });
}

function commandFiles(dir = COMMANDS_DIR, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.isDirectory()) return commandFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`);
    return entry.name.endsWith('.js') ? [`${prefix}${entry.name}`] : [];
  });
}

const commandName = file => require(path.join(COMMANDS_DIR, file)).command.split(' ')[0];
const topLevel = commandFiles().filter(file => !file.includes('/'));
const nested = { cloud: commandFiles().filter(f => f.startsWith('cloud/')), tokens: commandFiles().filter(f => f.startsWith('tokens/')) };

test('every command module loads and exports what yargs needs', () => {
  const files = commandFiles();
  assert.ok(files.length >= 20, `found ${files.length} command files`);
  for (const file of files) {
    const mod = require(path.join(COMMANDS_DIR, file));
    assert.equal(typeof mod.command, 'string', `${file}: command`);
    assert.ok(mod.describe || mod.description || mod.desc, `${file}: description`);
    assert.ok(['object', 'function'].includes(typeof mod.builder), `${file}: builder`);
    assert.equal(typeof mod.handler, 'function', `${file}: handler`);
  }
});

test('miot --help lists every top-level command', async () => {
  const { code, out } = await runCli(['--help']);
  assert.equal(code, 0, out);
  for (const file of topLevel) {
    assert.match(out, new RegExp(`\\b${commandName(file)}\\b`), `${commandName(file)} listed`);
  }
});

test('miot without a command asks for one instead of crashing', async () => {
  const { code, out } = await runCli([]);
  assert.notEqual(code, 0);
  assert.match(out, /Not enough non-option arguments|at least 1/i);
  assert.doesNotMatch(out, /Error: Cannot find module|TypeError|ReferenceError/);
});

test('every top-level command shows its help', async () => {
  const results = await Promise.all(topLevel.map(async file => ({ file, ...(await runCli([commandName(file), '--help'])) })));
  for (const { file, code, out } of results) {
    assert.equal(code, 0, `${file}: ${out}`);
    assert.ok(out.includes(require(path.join(COMMANDS_DIR, file)).command.split(' ')[0]), `${file}: usage shown`);
    assert.doesNotMatch(out, /TypeError|ReferenceError|Cannot find module/, file);
  }
});

test('the nested cloud and tokens commands are wired up and show their help', async () => {
  for (const [group, files] of Object.entries(nested)) {
    const { code, out } = await runCli([group, '--help']);
    assert.equal(code, 0, out);
    for (const file of files) assert.match(out, new RegExp(`${group} ${commandName(file)}\\b`), `${group} ${commandName(file)} listed`);
    const results = await Promise.all(files.map(async file => ({ file, ...(await runCli([group, commandName(file), '--help'])) })));
    for (const result of results) {
      assert.equal(result.code, 0, `${result.file}: ${result.out}`);
      assert.doesNotMatch(result.out, /TypeError|ReferenceError|Cannot find module/, result.file);
    }
  }
});

test('the test command shows the options it accepts', async () => {
  const { out } = await runCli(['test', '--help']);
  for (const option of ['--token', '--retries', '--timeout', '--spec', '--debug']) assert.ok(out.includes(option), option);
});
