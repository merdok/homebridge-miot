const log = require('../log');
const chalk = require('chalk');
const envPaths = require('env-paths');
const MiioProtocolHelper = require('../../lib/tools/MiioProtocolHelper');
const { runDeviceCheck } = require('../../lib/tools/DeviceCheck');

exports.command = 'device <ip>';
exports.description = 'Set up a device like the plugin does in Homebridge, and show which device class it uses and the values it reads';
exports.builder = {
  token: {
    required: false,
    alias: 't',
    type: 'string',
    description: 'The device token'
  },
  model: {
    required: false,
    alias: 'm',
    type: 'string',
    description: 'The device model, like the model option in the plugin config (by default the device is asked)'
  },
  wait: {
    required: false,
    alias: 'w',
    type: 'number',
    default: 30,
    description: 'Seconds to wait for the device'
  },
  debug: {
    required: false,
    alias: 'd',
    type: 'boolean',
    description: 'Show the log of the plugin'
  }
};

// The plugin logs warnings and errors; with --debug also everything else.
function pluginLog(debug) {
  const plain = message => log.plain(chalk.gray(message));
  return {
    info: message => debug && plain(message),
    debug: message => debug && plain(message),
    warn: message => log.warn(message),
    error: message => log.error(message)
  };
}

function printInfo(info) {
  log.plain(`  Model:         ${chalk.bold(info.model)}`);
  log.plain(`  Name:          ${info.name}`);
  log.plain(`  Device id:     ${info.deviceId || '-'}`);
  log.plain(`  Firmware:      ${info.firmware || '-'}`);
  log.plain(`  Device type:   ${info.type}`);
  log.plain(`  Device class:  ${info.deviceClass.text}`);
  if (info.requiresMiCloud) {
    log.plain(`  Connection:    ${chalk.yellow('the plugin uses the MiCloud for this model; read over the local network here')}`);
  } else {
    log.plain(`  Connection:    local network`);
  }
}

exports.handler = async argv => {
  const { ip, token, model, wait, debug } = argv;

  const storedToken = MiioProtocolHelper.getStoredToken(ip);
  if (!storedToken && !token) {
    log.error(`No stored token for the device ${chalk.yellow(ip)} found! Please store a token or use the --token argument!`);
    process.exit(1);
  }

  log.info(`Setting up the device at ${chalk.yellow(ip)} like the plugin does...`);
  const result = await runDeviceCheck({
    ip,
    token: token || storedToken,
    model,
    storagePath: envPaths('miot').cache,
    log: pluginLog(debug),
    timeoutMs: wait * 1000,
    deepDebug: !!debug
  });

  if (result.info) {
    log.plain('');
    printInfo(result.info);
  }

  if (!result.ok) {
    log.plain('');
    log.error(result.reason);
    process.exit(1);
  }

  log.plain('');
  const notRead = result.properties.filter(property => !property.read).length;
  log.plain(`Properties (${result.properties.length} readable${notRead > 0 ? `, ${notRead} not requested by the plugin` : ''}):`);
  for (const property of result.properties) {
    const value = property.read ? chalk.bold(JSON.stringify(property.value)) : chalk.gray('not requested');
    log.plain(`  ${property.name} ${chalk.gray(`(${property.id})`)}: ${value}`);
  }
  log.plain('');
  if (['model', 'custom'].includes(result.info.deviceClass.kind)) {
    log.success('The device works with the plugin.');
  } else {
    log.warn(`The device answers, but the plugin only supports it partly: ${result.info.deviceClass.text}. Consider requesting device support.`);
  }
  process.exit(0);
};
