const log = require('../log');
const chalk = require('chalk');
const MiioProtocolHelper = require('../../lib/tools/MiioProtocolHelper');
const MiotSpecFetcher = require('../../lib/protocol/MiotSpecFetcher');
const LanChecks = require('../utils/lan-checks');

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

  let info;
  try {
    log.info(`Connecting to device at ${chalk.yellow(ip)}`);
    await MiioProtocolHelper.connect(ip, tokenToUse);
    info = await MiioProtocolHelper.getInfo(ip, retries, timeout, debug);
    log.success(`Connected to device at ${chalk.yellow(ip)}! Token and ip are correct!`);
    log.plain(`Device info:`);
    log.plain(`${chalk.bold(JSON.stringify(info, null, 2))}`);
  } catch (err) {
    log.plain(err.message);
    log.error(`Could not connect to the device at ${chalk.yellow(ip)}! Make sure the ip and token are correct!`);
    process.exit(0);
  }

  const protocol = MiioProtocolHelper.miioProtocol;
  const bundled = LanChecks.findBundledDeviceClass(info.model);

  // local MIoT
  log.plain('');
  log.info(`Checking whether the device can be controlled with MIoT over LAN...`);
  let deviceSpec = null;
  if (spec) {
    try {
      deviceSpec = await MiotSpecFetcher.fetchMiotSpecByModel(info.model, true);
    } catch (err) {
      log.warn(`Could not load the device spec, only reading property 2.1: ${err.message}`);
    }
  }
  const miot = await LanChecks.checkLocalMiot(protocol, ip, LanChecks.testProperties(deviceSpec, info.did), { retries, timeout });
  if (miot.status === 'ok') {
    log.success(`Local MIoT works: read ${miot.read} of ${miot.requested} properties over LAN (${miot.values.map(value => `${value.siid}.${value.piid} = ${JSON.stringify(value.value)}`).join(', ')}).`);
  } else if (miot.status === 'no-miot') {
    log.error(`The device does not support MIoT (${miot.detail}). It is probably an older miIO device, which homebridge-miot does not support.`);
  } else {
    log.error(`Local MIoT does not work: ${miot.detail}. The device can probably only be controlled through MiCloud.`);
  }

  if (bundled && bundled.requiresMiCloud) {
    if (miot.status === 'ok') {
      log.warn(`homebridge-miot marks ${info.model} as MiCloud only, but local MIoT works for this device. Please report this in an issue so the device class can be updated.`);
    } else {
      log.info(`homebridge-miot already marks ${info.model} as MiCloud only and uses MiCloud for it automatically. Add your MiCloud credentials to the device config.`);
    }
  } else if (miot.status !== 'ok' && miot.status !== 'no-miot') {
    log.info(`To use the device with homebridge-miot, add your MiCloud credentials to the device config and set ${chalk.cyan('forceMiCloud')}.`);
  }

  // LAN push updates
  log.plain('');
  log.info(`Checking whether the device supports LAN push updates (localSubscribe)...`);
  const sub = await LanChecks.checkLanSubscribe(protocol, ip);
  const usesMiCloud = miot.status === 'failed' || miot.status === 'prop-errors' || (bundled && bundled.requiresMiCloud);
  if (sub.status === 'supported' && usesMiCloud) {
    log.info(`The device accepts LAN push subscriptions, but homebridge-miot connects to it through MiCloud, so ${chalk.cyan('localSubscribe')} would have no effect.`);
  } else if (sub.status === 'supported') {
    log.success(`LAN push updates are supported: the device accepted the subscription (removed again right away). You can enable ${chalk.cyan('localSubscribe')} for this device.`);
  } else if (sub.status === 'no-answer') {
    log.warn(`The device did not answer the identity probe, so LAN push support is unknown. Try again.`);
  } else if (sub.status === 'timeout') {
    log.warn(`The subscription request timed out, so LAN push support is unknown. Try again.`);
  } else if (sub.status === 'refused') {
    log.info(`LAN push updates are not supported: the device refused the subscription (${sub.detail}). Polling works as usual.`);
  } else {
    log.info(`LAN push updates are not supported (${sub.detail}). Polling works as usual.`);
  }
  log.plain(`Use ${chalk.cyan(`miot subscribe ${ip}`)} to watch the pushes the device sends.`);

  process.exit(0);
};
