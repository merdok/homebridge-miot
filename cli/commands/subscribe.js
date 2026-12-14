const log = require('../log');
const chalk = require('chalk');
const MiioProtocolHelper = require('../../lib/tools/MiioProtocolHelper');
const MiioSubscription = require('../../lib/protocol/MiioSubscription');
const MiotSpecFetcher = require('../../lib/protocol/MiotSpecFetcher');

const PROBE_TIMEOUT_MS = 5000;
const KEEP_ALIVE_MS = 30000;
const DUPLICATE_WINDOW_MS = 10000;

exports.command = 'subscribe <ip>';
exports.description = 'Experimental: subscribe to a device over LAN (miIO.sub) and print the property and event pushes it sends';
exports.builder = {
  token: {
    required: false,
    alias: 't',
    type: 'string',
    description: 'The device token'
  },
  duration: {
    required: false,
    alias: 'D',
    type: 'number',
    default: 300,
    description: 'How long to listen, in seconds'
  },
  spec: {
    required: false,
    type: 'boolean',
    default: true,
    description: 'Fetch the device spec to show property and event names (use --no-spec to skip)'
  },
  debug: {
    required: false,
    alias: 'd',
    type: 'boolean',
    description: 'Enable debug output'
  }
};

exports.handler = async argv => {
  const { ip, token, duration, spec, debug } = argv;

  const tokenToUse = token || MiioProtocolHelper.getStoredToken(ip);
  if (!tokenToUse) {
    log.error(`No stored token for the device ${chalk.yellow(ip)} found! Please store a token or use the --token argument!`);
    process.exit(0);
  }

  const protocol = MiioProtocolHelper.miioProtocol;
  MiioProtocolHelper.logger.setDeepDebugLogEnabled(!!debug);
  protocol.updateDevice(ip, { token: tokenToUse });

  const virtualDid = MiioSubscription.randomVirtualDid();
  let subscribedTimestamp = null;
  let propertyCount = 0;
  let eventCount = 0;
  let otherCount = 0;
  const seen = new Map();
  let names = { properties: new Map(), events: new Map() };
  let keepAlive = null;
  let stopping = false;

  // Probe replies are plain 32-byte packets, so watch the raw socket for them.
  let probeWaiter = null;
  protocol._socket.on('message', (msg, rinfo) => {
    if (rinfo.address !== ip || !probeWaiter) return;
    const reply = MiioSubscription.parseProbeReply(msg);
    if (reply) {
      probeWaiter(reply);
      probeWaiter = null;
    }
  });

  const probe = () => new Promise(resolve => {
    const timer = setTimeout(() => { probeWaiter = null; resolve(null); }, PROBE_TIMEOUT_MS);
    probeWaiter = reply => { clearTimeout(timer); resolve(reply); };
    protocol._socketSend(MiioSubscription.buildIdentityProbe(virtualDid), ip).catch(() => {});
  });

  const subscribe = async () => {
    const timestamp = Math.floor(Date.now() / 1000);
    try {
      const result = await protocol.send(ip, 'miIO.sub', MiioSubscription.subscribeParams(virtualDid, timestamp), { retries: 2, timeout: 5000 });
      if (result && result.code === 0) {
        subscribedTimestamp = timestamp;
        log.success(`Subscribed. Device response: ${JSON.stringify(result)}`);
      } else {
        log.warn(`The device answered miIO.sub but did not confirm it: ${JSON.stringify(result)}`);
      }
    } catch (err) {
      log.error(`miIO.sub failed: ${err.message || JSON.stringify(err)}${err.code !== undefined ? ` (code ${err.code})` : ''}`);
    }
  };

  const label = (map, siid, id) => {
    const name = map.get(`${siid}.${id}`);
    return name ? `${chalk.cyan(name)} (${siid}.${id})` : chalk.cyan(`${siid}.${id}`);
  };

  protocol.on('push', (address, msg) => {
    if (address !== ip) return;
    protocol.acknowledge(ip, msg.id).catch(() => {});
    const now = Date.now();
    if (seen.has(msg.id) && now - seen.get(msg.id) < DUPLICATE_WINDOW_MS) return; // retransmission
    seen.set(msg.id, now);

    const time = new Date().toLocaleTimeString();
    if (msg.method === 'properties_changed' && Array.isArray(msg.params)) {
      for (const param of msg.params) {
        propertyCount++;
        log.plain(`${chalk.gray(time)} ${chalk.green('property')} ${label(names.properties, param.siid, param.piid)} = ${chalk.bold(JSON.stringify(param.value))}`);
      }
    } else if (msg.method === 'event_occured' && msg.params && msg.params.siid !== undefined) {
      eventCount++;
      const args = (msg.params.arguments || []).map(arg => `${label(names.properties, msg.params.siid, arg.piid)} = ${JSON.stringify(arg.value)}`);
      log.plain(`${chalk.gray(time)} ${chalk.magenta('event')}    ${label(names.events, msg.params.siid, msg.params.eiid)}${args.length ? ` ${args.join(', ')}` : ''}`);
    } else {
      otherCount++;
      log.plain(`${chalk.gray(time)} ${chalk.yellow('other')}    ${msg.method} ${JSON.stringify(msg.params)}`);
    }
  });

  const stop = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(keepAlive);
    if (subscribedTimestamp !== null) {
      try {
        const result = await protocol.send(ip, 'miIO.unsub', MiioSubscription.subscribeParams(virtualDid, subscribedTimestamp), { retries: 1, timeout: 5000 });
        log.info(`Unsubscribed. Device response: ${JSON.stringify(result)}`);
      } catch (err) {
        log.warn(`miIO.unsub failed: ${err.message || JSON.stringify(err)}`);
      }
    }
    log.info(`Received ${propertyCount} property change(s), ${eventCount} event(s) and ${otherCount} other message(s).`);
    if (propertyCount + eventCount + otherCount === 0) {
      log.warn('No pushes received. Either the device does not support LAN subscriptions, or nothing changed while listening. Try again and change something on the device (power, mode, start/stop) while the command runs.');
    }
    process.exit(0);
  };
  process.on('SIGINT', stop);

  log.info(`Probing ${chalk.yellow(ip)} (virtual did ${virtualDid})...`);
  const reply = await probe();
  if (!reply) {
    log.error(`The device did not answer the identity probe on UDP port 54321. Check the ip and the network.`);
    process.exit(0);
  }
  log.info(`Device did ${reply.did} answered.`);
  if (reply.subscription) {
    log.success(`The device advertises LAN subscription support: subscription timestamp ${reply.subscription.timestamp}, type ${reply.subscription.type}, wildcard ${reply.subscription.wildcard ? 'yes' : 'no'}.`);
  } else {
    log.warn('The device did not advertise LAN subscription support (no MSUB in its probe reply). It probably does not support miIO.sub, trying anyway.');
  }

  if (spec) {
    try {
      const info = await protocol.getInfo(ip);
      const fetched = await MiotSpecFetcher.fetchMiotSpecByModel(info.model, true);
      for (const prop of Object.values(fetched.properties || {})) names.properties.set(`${prop.siid}.${prop.piid}`, prop.name);
      for (const evt of Object.values(fetched.events || {})) names.events.set(`${evt.siid}.${evt.eiid}`, evt.name);
      log.info(`Model ${chalk.yellow(info.model)}: spec loaded (${names.properties.size} properties, ${names.events.size} events).`);
    } catch (err) {
      log.warn(`Could not load the device spec, showing raw ids: ${err.message}`);
    }
  }

  await subscribe();
  log.info(`Listening for ${duration} s. Change something on the device to trigger pushes. Press Ctrl+C to stop early.`);

  keepAlive = setInterval(async () => {
    const keepAliveReply = await probe();
    if (!keepAliveReply) {
      log.warn('No answer to the keep-alive probe.');
    } else if (keepAliveReply.subscription && subscribedTimestamp !== null && keepAliveReply.subscription.timestamp !== subscribedTimestamp) {
      log.warn(`The device no longer has our subscription (its timestamp is ${keepAliveReply.subscription.timestamp}). Resubscribing.`);
      await subscribe();
    }
  }, KEEP_ALIVE_MS);

  setTimeout(stop, duration * 1000);
};
