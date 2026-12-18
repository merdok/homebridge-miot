const CACHE_MS = 30000;

// Whether a device is online in the MiCloud, for a device that is not connected through it. The
// answer is kept for 30 seconds, and checks that run at the same time share one request.
class MiCloudReachability {
  constructor(logger) {
    this.logger = logger;
    this.checkedAt = 0;
    this.reachable = false;
    this.inFlight = null;
  }

  // session: a MiCloudSession; force skips the kept answer
  async isReachable(deviceId, session, force = false) {
    if (!force && Date.now() - this.checkedAt < CACHE_MS) {
      return this.reachable;
    }
    if (this.inFlight) {
      return this.inFlight;
    }

    this.inFlight = this._check(deviceId, session)
      .then(reachable => {
        this.checkedAt = Date.now();
        this.reachable = reachable;
        return reachable;
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }

  async _check(deviceId, session) {
    try {
      return await session.run(async miCloud => {
        const cloudDevice = await miCloud.getDevice(deviceId);
        return !!cloudDevice && cloudDevice.isOnline !== false;
      });
    } catch (err) {
      this.logger.debug(`MiCloud reachability check failed: ${err.message}`);
      return false;
    }
  }
}

module.exports = MiCloudReachability;
