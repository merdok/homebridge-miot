const EventEmitter = require('events');
const MiioSubscription = require('./MiioSubscription.js');

const PROBE_TIMEOUT_MS = 5000;
const KEEP_ALIVE_MS = 30000;
const REBOOT_RESUBSCRIBE_DELAY_MS = 5000;
const DUPLICATE_WINDOW_MS = 10000;

// Keeps one device subscribed to LAN pushes (miIO.sub), so the device sends
// properties_changed and event_occured messages instead of only being polled.
//
// start() probes the device. If it advertises a wildcard subscription it subscribes
// and then re-probes every KEEP_ALIVE_MS: a different subscription timestamp in the
// reply means the device lost our subscription (for example after a reboot), so we
// subscribe again. Devices without support are reported once and left alone for
// the rest of the session; polling keeps working either way.
//
// Emits 'properties' (properties_changed params) and 'event' (event_occured params).
class MiioSubscriber extends EventEmitter {
  constructor(miioProtocol, logger, { getIp, virtualDid, keepAliveMs = KEEP_ALIVE_MS, probeTimeoutMs = PROBE_TIMEOUT_MS, rebootDelayMs = REBOOT_RESUBSCRIBE_DELAY_MS } = {}) {
    super();
    this.miioProtocol = miioProtocol;
    this.logger = logger;
    this.getIp = getIp;
    this.virtualDid = virtualDid || MiioSubscription.randomVirtualDid();
    this.keepAliveMs = keepAliveMs;
    this.probeTimeoutMs = probeTimeoutMs;
    this.rebootDelayMs = rebootDelayMs;

    this.running = false;
    this.unsupported = false;
    this.subscribedTimestamp = null;
    this.reportedEnabled = false;
    this.ticking = false;
    this.keepAliveTimer = null;
    this.rebootTimer = null;
    this.probeWaiter = null;
    this.seenPushes = new Map();

    this._onProbe = this._onProbe.bind(this);
    this._onPush = this._onPush.bind(this);
  }

  isSubscribed() {
    return this.subscribedTimestamp !== null;
  }

  start() {
    if (this.running || this.unsupported) return;
    this.running = true;
    this.miioProtocol.on('probe', this._onProbe);
    this.miioProtocol.on('push', this._onPush);
    // unref: the subscriber must never keep the process alive on its own
    this.keepAliveTimer = setInterval(() => this._tick(), this.keepAliveMs);
    if (this.keepAliveTimer.unref) this.keepAliveTimer.unref();
    this._tick();
  }

  stop({ unsubscribe = false } = {}) {
    const wasSubscribed = this.subscribedTimestamp;
    this.running = false;
    clearInterval(this.keepAliveTimer);
    clearTimeout(this.rebootTimer);
    this.keepAliveTimer = null;
    this.rebootTimer = null;
    this.miioProtocol.removeListener('probe', this._onProbe);
    this.miioProtocol.removeListener('push', this._onPush);
    if (this.probeWaiter) this.probeWaiter(null);
    this.subscribedTimestamp = null;
    if (unsubscribe && wasSubscribed !== null) {
      this.miioProtocol.send(this.getIp(), 'miIO.unsub', MiioSubscription.subscribeParams(this.virtualDid, wasSubscribed), { retries: 0, timeout: 3000 })
        .catch(err => this.logger.debug(`LAN push unsubscribe failed: ${err.message || err}`));
    }
  }

  async _tick() {
    if (!this.running || this.ticking) return;
    this.ticking = true;
    try {
      const reply = await this._probe();
      if (!this.running) return;
      if (!reply) {
        this.logger.debug('No answer to the LAN push probe, trying again later.');
        return;
      }
      if (!reply.subscription || !reply.subscription.wildcard) {
        this._markUnsupported('This device does not support LAN push updates; using polling only.');
        return;
      }
      if (this.subscribedTimestamp === null || reply.subscription.timestamp !== this.subscribedTimestamp) {
        if (this.subscribedTimestamp !== null) {
          this.logger.debug('The device lost the LAN push subscription, subscribing again.');
        }
        await this._subscribe();
      }
    } finally {
      this.ticking = false;
    }
  }

  async _subscribe() {
    const timestamp = Math.floor(Date.now() / 1000);
    try {
      const result = await this.miioProtocol.send(this.getIp(), 'miIO.sub', MiioSubscription.subscribeParams(this.virtualDid, timestamp), { retries: 1, timeout: 5000 });
      if (!this.running) return;
      if (result && result.code === 0) {
        this.subscribedTimestamp = timestamp;
        if (!this.reportedEnabled) {
          this.reportedEnabled = true;
          this.logger.info('LAN push updates enabled.');
        } else {
          this.logger.debug('LAN push subscription renewed.');
        }
      } else {
        this._markUnsupported(`The device did not accept the LAN push subscription (response: ${JSON.stringify(result)}); using polling only.`);
      }
    } catch (err) {
      if (!this.running) return;
      if (err && err.code === 'timeout') {
        this.logger.debug('The LAN push subscription request timed out, trying again later.');
      } else {
        this._markUnsupported(`The device refused the LAN push subscription (${err && err.message ? err.message : JSON.stringify(err)}${err && err.code !== undefined ? `, code ${err.code}` : ''}); using polling only.`);
      }
    }
  }

  _markUnsupported(message) {
    this.unsupported = true;
    this.logger.info(message);
    this.stop();
  }

  _probe() {
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.probeWaiter = null;
        resolve(null);
      }, this.probeTimeoutMs);
      this.probeWaiter = reply => {
        clearTimeout(timer);
        this.probeWaiter = null;
        resolve(reply);
      };
      Promise.resolve(this.miioProtocol._socketSend(MiioSubscription.buildIdentityProbe(this.virtualDid), this.getIp())).catch(() => {});
    });
  }

  _onProbe(address, buffer) {
    if (address !== this.getIp() || !this.probeWaiter) return;
    const reply = MiioSubscription.parseProbeReply(buffer);
    if (reply) this.probeWaiter(reply);
  }

  _onPush(address, msg) {
    if (address !== this.getIp() || !msg) return;
    if (msg.id !== undefined) {
      Promise.resolve(this.miioProtocol.acknowledge(address, msg.id)).catch(() => {});
      // devices retransmit pushes, handle each id once
      const now = Date.now();
      for (const [id, seenAt] of this.seenPushes) {
        if (now - seenAt >= DUPLICATE_WINDOW_MS) this.seenPushes.delete(id);
      }
      if (this.seenPushes.has(msg.id)) return;
      this.seenPushes.set(msg.id, now);
    }

    if (msg.method === 'properties_changed' && Array.isArray(msg.params)) {
      this.emit('properties', msg.params);
    } else if (msg.method === 'event_occured' && msg.params && msg.params.siid !== undefined && msg.params.eiid !== undefined) {
      this.emit('event', msg.params);
    } else if (msg.method === 'event.miio_reboot') {
      // the device dropped its subscriptions; renew once it is back up
      this.logger.debug('The device rebooted, renewing the LAN push subscription shortly.');
      this.subscribedTimestamp = null;
      clearTimeout(this.rebootTimer);
      this.rebootTimer = setTimeout(() => this._tick(), this.rebootDelayMs);
      if (this.rebootTimer.unref) this.rebootTimer.unref();
    } else {
      this.logger.deepDebug(`Ignoring LAN push ${msg.method}: ${JSON.stringify(msg.params)}`);
    }
  }
}

module.exports = MiioSubscriber;
