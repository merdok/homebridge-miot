const assert = require('node:assert/strict');
const test = require('node:test');
const chalk = require('chalk');

const log = require('../cli/log.js');

// Config option names in the texts of the device report are marked with backticks; the CLI shows
// them highlighted, without the backticks.

test('config option names are highlighted without their backticks', () => {
  const level = chalk.level;
  try {
    chalk.level = 1;
    assert.equal(log.highlightConfig('You can enable `localSubscribe` for this device.'), `You can enable ${chalk.cyan.bold('localSubscribe')} for this device.`);
    chalk.level = 0;
    assert.equal(log.highlightConfig('set `forceMiCloud` and `localSubscribe`'), 'set forceMiCloud and localSubscribe');
    assert.equal(log.highlightConfig('no option here'), 'no option here');
  } finally {
    chalk.level = level;
  }
});
