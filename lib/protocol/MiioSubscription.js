const crypto = require('crypto');

// Helpers for the miIO LAN subscription (miIO.sub), which makes a MIoT device push
// properties_changed and event_occured messages to the subscribing client.
//
// The client identifies itself with a 64-bit "virtual did". It sends that in an
// identity probe: the standard 32-byte hello with "MDID" at bytes 16-19 and the
// virtual did at bytes 20-27. A device that supports subscriptions answers with
// "MSUB" at 16-19, its current subscription timestamp at 20-23, "PUB" at 24-26, the
// subscription type at 27 and 0xFE at 28 when it supports a wildcard subscription.
// A subscription timestamp different from the one we subscribed with means the
// device no longer has our subscription (for example after a reboot).

const PROBE_LENGTH = 32;
const HEADER = 0x2131;
const WILDCARD_SUBSCRIPTION = 0xFE;

class MiioSubscription {

  static randomVirtualDid() {
    let value = 0n;
    while (value === 0n) {
      value = crypto.randomBytes(8).readBigUInt64BE(0);
    }
    return value.toString();
  }

  // A stable virtual did for a seed (e.g. the device id), so a restart reuses the
  // same identity instead of leaving stale subscriptions behind on the device.
  static virtualDidFor(seed) {
    const digest = crypto.createHash('sha256').update(String(seed)).digest();
    const value = digest.readBigUInt64BE(0);
    return (value === 0n ? 1n : value).toString();
  }

  static buildIdentityProbe(virtualDid) {
    const probe = Buffer.alloc(PROBE_LENGTH);
    probe.writeUInt16BE(HEADER, 0);
    probe.writeUInt16BE(PROBE_LENGTH, 2);
    probe.fill(0xFF, 4, 16);
    probe.write('MDID', 16, 'latin1');
    probe.writeBigUInt64BE(BigInt(virtualDid), 20);
    return probe;
  }

  // Returns null when the buffer is not a 32-byte probe reply. `subscription` is
  // null when the device did not advertise subscription support.
  static parseProbeReply(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length !== PROBE_LENGTH || buffer.readUInt16BE(0) !== HEADER) {
      return null;
    }
    const advertisesSubscription = buffer.toString('latin1', 16, 20) === 'MSUB' &&
      buffer.toString('latin1', 24, 27) === 'PUB';
    return {
      did: buffer.readBigUInt64BE(4).toString(),
      stamp: buffer.readUInt32BE(12),
      subscription: advertisesSubscription ? {
        timestamp: buffer.readUInt32BE(20),
        type: buffer[27],
        wildcard: buffer[28] === WILDCARD_SUBSCRIPTION
      } : null
    };
  }

  static subscribeParams(virtualDid, timestamp) {
    return { version: '2.0', did: String(virtualDid), update_ts: timestamp, sub_method: '.' };
  }

}

module.exports = MiioSubscription;
