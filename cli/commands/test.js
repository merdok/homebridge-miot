const log = require('../log');
const chalk = require('chalk');
const MiioProtocolHelper = require('../../lib/tools/MiioProtocolHelper');
const MiotSpecFetcher = require('../../lib/spec/MiotSpecFetcher');
const LanChecks = require('../../lib/tools/LanChecks');

exports.command = 'test <ip>';
exports.description = 'Test the connection to a device, and whether it works with local MIoT and LAN push updates';
exports.builder = {
  token: {
    required: false,
    alias: 't',
    type: 'string',
    description: 'The device token'
  },
  retries: {
    required: false,
    alias: 'r',
    type: 'number',
    description: 'Number of retries'
  },
  timeout: {
    required: false,
    alias: 'T',
    type: 'number',
    description: 'Timeout'
  },
  spec: {
    required: false,
    type: 'boolean',
    default: true,
    description: 'Fetch the device spec to choose the properties for the local MIoT check (use --no-spec to only read 2.1)'
  },
  debug: {
    required: false,
    alias: 'd',
    type: 'boolean',
    description: 'Enable debug output'
  }
};

exports.handler = async argv => {
  const {
    ip,
    token,
    retries,
    timeout,
    spec,
    debug
  } = argv;

  let storedToken = MiioProtocolHelper.getStoredToken(ip);

  if (!storedToken && !token) {
    log.error(`No stored token for the device ${chalk.yellow(ip)} found! Please store a token or use the --token argument!`);
    process.exit(0);
  }

  let tokenToUse = token || storedToken;

  const protocol = MiioProtocolHelper.miioProtocol;
  MiioProtocolHelper.logger.setDeepDebugLogEnabled(!!debug);
  log.info(`Testing the device at ${chalk.yellow(ip)}...`);
  const result = await LanChecks.runDeviceTest(protocol, ip, tokenToUse, {
    retries,
    timeout,
    fetchSpec: spec ? model => MiotSpecFetcher.fetchMiotSpecByModel(model, true) : null
  });

  let lastCheck = null;
  for (const { check, level, text } of result.steps) {
    if (lastCheck && check !== lastCheck) log.plain('');
    lastCheck = check;
    log[level](log.highlightConfig(text));
    if (check === 'connection' && result.info) {
      log.plain(`Device info:`);
      log.plain(`${chalk.bold(JSON.stringify(result.info, null, 2))}`);
    }
  }
  if (result.connected) {
    log.plain(`Use ${chalk.cyan(`miot subscribe ${ip}`)} to watch the pushes the device sends.`);
  }

  process.exit(0);
};
