const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const MiotSpecFetcher = require('../lib/protocol/MiotSpecFetcher.js');
const MiotSpecClassGenerator = require('../lib/tools/MiotSpecClassGenerator.js');

// The generator used to write the entries without waiting for them (forEach with an async
// callback), so entries could land after the closing brace of their method and about every
// second generated device class did not even parse.

const range = count => Array.from({ length: count }, (_, i) => i + 1);

const SPEC = {
  type: 'urn:miot-spec-v2:device:fan:0000A005:test-fan:1',
  description: 'Fan',
  services: range(8).map(siid => ({ siid, type: `urn:miot-spec-v2:service:s${siid}:0000780${siid}:test-fan:1`, description: `Service ${siid}` })),
  properties: Object.fromEntries(range(40).map(piid => [`fan:p${piid}`, { siid: 2, piid, type: `urn:miot-spec-v2:property:p${piid}:00000001:test-fan:1`, description: `It's property ${piid}`, format: 'uint8', access: ['read'] }])),
  actions: Object.fromEntries(range(10).map(aiid => [`fan:a${aiid}`, { siid: 2, aiid, type: `urn:miot-spec-v2:action:a${aiid}:00002801:test-fan:1`, description: `Action ${aiid}`, in: [], out: [] }])),
  events: Object.fromEntries(range(10).map(eiid => [`fan:e${eiid}`, { siid: 2, eiid, type: `urn:miot-spec-v2:event:e${eiid}:00005001:test-fan:1`, description: `Event ${eiid}`, arguments: [] }]))
};

async function generate(t) {
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-generator-test-'));
  t.after(() => fs.rm(outputDir, { recursive: true, force: true }));
  // no network: hand the generator a copy of the spec (it deletes the names from it)
  t.mock.method(MiotSpecFetcher, 'fetchMiotSpecFromUrl', async () => structuredClone(SPEC));
  const generator = new MiotSpecClassGenerator('test.fan.v1', 'https://example.invalid/spec', 'Test Fan', null, false, outputDir);
  generator.logger = { info() {}, error() {}, warn() {}, debug() {} };
  await generator.generate();
  return fs.readFile(generator.getOutputFilePath(), 'utf8');
}

function methodBody(source, name) {
  const match = source.match(new RegExp(`  ${name}\\(\\) \\{\\n([\\s\\S]*?)\\n  \\}\\n`));
  assert.ok(match, `${name} found`);
  return match[1].split('\n');
}

test('the generated device class is valid JavaScript', async t => {
  const source = await generate(t);
  assert.doesNotThrow(() => new vm.Script(source, { filename: 'test.fan.v1.js' }));
});

test('every entry is written inside its method, in spec order', async t => {
  const source = await generate(t);
  assert.deepEqual(methodBody(source, 'initDeviceServices').map(line => JSON.parse(line.match(/'(.*)'/)[1]).siid), range(8));
  assert.deepEqual(methodBody(source, 'initDeviceProperties').map(line => line.match(/addPropertyByString\('([^']+)'/)[1]), Object.keys(SPEC.properties));
  assert.deepEqual(methodBody(source, 'initDeviceActions').map(line => line.match(/addActionByString\('([^']+)'/)[1]), Object.keys(SPEC.actions));
  assert.deepEqual(methodBody(source, 'initDeviceEvents').map(line => line.match(/addEventByString\('([^']+)'/)[1]), Object.keys(SPEC.events));
});

test('generating the same spec twice gives the same file', async t => {
  assert.equal(await generate(t), await generate(t));
});

test('quotes in spec texts are escaped in the generated strings', async t => {
  const source = await generate(t);
  assert.ok(source.includes("It\\'s property 1"), 'apostrophe escaped');
});
