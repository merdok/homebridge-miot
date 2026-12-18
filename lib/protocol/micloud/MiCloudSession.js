const fs = require('fs').promises;
const MiCloud = require('./MiCloud.js');

const DEFAULT_TIMEOUT_MS = 10000;

// A short MiCloud session for requests beside the device control: map files, room data and the
// reachability check. It uses its own MiCloud client, so these requests never switch the device
// control to the MiCloud or mark a healthy local connection disconnected.
//
// A usable cached session (the user opted into cached sessions) is tried first. When it fails and
// credentials are configured, it logs in once more and keeps and saves the new session. A user with
// only credentials just logs in; nothing is saved, so nobody is opted into session caching silently.
class MiCloudSession {
  constructor(miCloudConfig, logger) {
    this.miCloudConfig = miCloudConfig;
    this.logger = logger;
  }

  // Runs operation(miCloud) and returns its result. The client is logged out afterwards.
  async run(operation) {
    let miCloud = this._createClient();
    let usedCachedSession = false;
    try {
      if (this.miCloudConfig.hasUsableCachedSession()) {
        miCloud.setServiceToken(this.miCloudConfig.getCachedSession());
        usedCachedSession = true;
      } else {
        await miCloud.login(this.miCloudConfig.getUsername(), this.miCloudConfig.getPassword());
      }
      miCloud.setCountry(this.miCloudConfig.getCountry());
      try {
        return await operation(miCloud);
      } catch (err) {
        if (!usedCachedSession || !this.miCloudConfig.hasCredentials()) {
          throw err;
        }

        this.logger.debug(`Cached MiCloud session failed. Refreshing it with configured credentials.`);
        this._logout(miCloud, 'Could not reset the cached MiCloud session');
        miCloud = this._createClient();
        await miCloud.login(this.miCloudConfig.getUsername(), this.miCloudConfig.getPassword());
        miCloud.setCountry(this.miCloudConfig.getCountry());
        // a cached session was used, so the user opted into cached sessions: keep the new one
        this.miCloudConfig.setCachedSession(miCloud.getServiceToken());
        await this._saveCachedSession();
        return await operation(miCloud);
      }
    } finally {
      this._logout(miCloud, 'Could not close the temporary MiCloud session');
    }
  }

  _createClient() {
    const miCloud = new MiCloud(this.logger);
    miCloud.setRequestTimeout(this.miCloudConfig.getTimeout() || DEFAULT_TIMEOUT_MS);
    return miCloud;
  }

  _logout(miCloud, failureText) {
    try {
      if (miCloud.isLoggedIn()) {
        miCloud.logout();
      }
    } catch (err) {
      this.logger.deepDebug(`${failureText}: ${err.message}`);
    }
  }

  async _saveCachedSession() {
    const cacheFile = this.miCloudConfig.getCachedSessionFile();
    if (!cacheFile || !this.miCloudConfig.getCachedSession()) {
      return;
    }
    try {
      await fs.writeFile(cacheFile, JSON.stringify(this.miCloudConfig.getCachedSession()), 'utf8');
    } catch (err) {
      this.logger.debug(`Could not save the refreshed MiCloud session: ${err.message}`);
    }
  }
}

module.exports = MiCloudSession;
