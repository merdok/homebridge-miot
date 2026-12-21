const log = require('../log');
const chalk = require('chalk');
const envPaths = require('env-paths');
const MiioProtocolHelper = require('../../lib/tools/MiioProtocolHelper');
const MiCloudHelper = require('../../lib/tools/MiCloudHelper');
const { getSession } = require('../utils/cloud-session');
const MiotSpecFetcher = require('../../lib/spec/MiotSpecFetcher');
const { runDeviceReport } = require('../../lib/tools/DeviceCheck');

exports.command = 'device <ip>';
exports.description = 'Check a device completely: the connection, local MIoT, how the plugin sets it up (device class and the values it reads) and LAN push updates';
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
    description: 'Seconds to wait for the plugin to set the device up'
  },
  retries: {
    required: false,
    alias: 'r',
    type: 'number',
    description: 'Number of retries of the connection check'
  },
  timeout: {
    required: false,
    alias: 'T',
    type: 'number',
    description: 'Timeout of the connection check in milliseconds'
  },
  cloud: {
    required: false,
    type: 'boolean',
    description: 'Set the device up through the MiCloud instead of the local network, with the session of miot cloud login'
  },
  storage: {
    required: false,
    type: 'string',
    choices: ['cli', 'homebridge'],
    default: 'cli',
    description: 'With --cloud: the cached MiCloud session to use, the one of the miot CLI or the one of the plugin in Homebridge'
  },
  'homebridge-storage': {
    required: false,
    type: 'string',
    description: 'With --storage homebridge: the Homebridge storage path (by default it is searched for)'
  },
  country: {
    required: false,
    alias: 'c',
    type: 'string',
    description: 'With --cloud: the MiCloud country (by default the one set with miot cloud country)'
  },
  did: {
    required: false,
    type: 'string',
    description: 'With --cloud: the device id (by default it is read from the device)'
  },
  'legacy-local-control': {
    required: false,
    type: 'boolean',
    default: false,
    description: 'Enable legacyLocalControl (for older miIO models that support local miIO control)'
  },
  debug: {
    required: false,
    alias: 'd',
    type: 'boolean',
    description: 'Show the log of the plugin'
  }
};

const TITLES = { connection: 'Connection', miot: 'Local MIoT', plugin: 'Plugin', subscribe: 'LAN push updates' };

function printInfo(info) {
  log.plain(`  Model:         ${chalk.bold(info.model)}`);
  log.plain(`  Name:          ${info.name}`);
  log.plain(`  Device id:     ${info.deviceId || '-'}`);
  log.plain(`  Firmware:      ${info.firmware || '-'}`);
  log.plain(`  Device type:   ${info.type}`);
  log.plain(`  Device class:  ${info.deviceClass.text}`);
  if (info.transport === 'cloud') {
    log.plain(`  Connection:    MiCloud`);
  } else if (info.requiresMiCloud) {
    log.plain(`  Connection:    ${chalk.yellow('the plugin uses the MiCloud for this model; read over the local network here')}`);
  } else {
    log.plain(`  Connection:    local network`);
  }
}

function printProperties(properties) {
  const notRead = properties.filter(property => !property.read).length;
  log.plain(`  Properties (${properties.length} readable${notRead > 0 ? `, ${notRead} not requested by the plugin` : ''}):`);
  for (const property of properties) {
    const value = property.read ? chalk.bold(JSON.stringify(property.value)) : chalk.gray('not requested');
    log.plain(`    ${property.name} ${chalk.gray(`(${property.id})`)}: ${value}`);
  }
}

exports.handler = async argv => {
  const { ip, token, model, wait, retries, timeout, debug, cloud, storage, homebridgeStorage, country, did, legacyLocalControl } = argv;

  const storedToken = MiioProtocolHelper.getStoredToken(ip);
  if (!storedToken && !token) {
    log.error(`No stored token for the device ${chalk.yellow(ip)} found! Please store a token or use the --token argument!`);
    process.exit(1);
  }

  // the plugin log apart from its warnings and errors (which are part of the report), with --debug
  const plain = message => debug && log.plain(chalk.gray(message));
  MiioProtocolHelper.logger.setDeepDebugLogEnabled(!!debug);

  let miCloud = null;
  if (cloud) {
    const { tokenJson } = getSession(storage, homebridgeStorage);
    if (!tokenJson) {
      log.error(`No MiCloud session found (${storage})! Log in first with ${chalk.cyan('miot cloud login')}.`);
      process.exit(1);
    }
    miCloud = { session: tokenJson, country: country || MiCloudHelper.getDefaultCountry() || 'cn', deviceId: did };
  }

  log.info(`Checking the device at ${chalk.yellow(ip)}${cloud ? ' through the MiCloud' : ''}...`);
  const result = await runDeviceReport({
    protocol: MiioProtocolHelper.miioProtocol,
    ip,
    token: token || storedToken,
    model,
    storagePath: envPaths('miot').cache,
    log: { info: plain, debug: plain },
    timeoutMs: wait * 1000,
    retries,
    timeout,
    fetchSpec: model => MiotSpecFetcher.fetchMiotSpecByModel(model, true),
    miCloud,
    legacyLocalControl: !!legacyLocalControl
  });

  let lastCheck = null;
  for (const { check, level, text } of result.steps) {
    if (check !== lastCheck) {
      log.plain('');
      log.plain(chalk.bold(TITLES[check] || check));
      lastCheck = check;
      if (check === 'plugin' && result.info) {
        printInfo(result.info);
        if (result.properties) printProperties(result.properties);
      }
    }
    log[level](log.highlightConfig(text));
  }
  if (debug && result.lanInfo) {
    log.plain('');
    log.plain(`Device info: ${JSON.stringify(result.lanInfo, null, 2)}`);
  }
  log.plain('');
  process.exit(result.ok ? 0 : 1);
};
