// The MiCloud settings of one device: the device part of the config wins over the global one.
// It wraps the config object it is given ({ global, device, cachedSession, cachedSessionFile }) and
// writes a new session into that same object.
class MiCloudConfig {
  constructor(config = {}) {
    this.config = config || {};
  }

  getUsername() {
    return this._get('username');
  }

  getPassword() {
    return this._get('password');
  }

  getCountry() {
    return this._get('country') || 'cn';
  }

  getTimeout() {
    return this._get('timeout');
  }

  isForced() {
    return this._get('forceMiCloud') === true;
  }

  useUnencryptedRequests() {
    return this._get('unencryptedRequests');
  }

  useCachedSession() {
    return this._get('useCachedSession');
  }

  getCachedSession() {
    return this.config.cachedSession;
  }

  setCachedSession(session) {
    this.config.cachedSession = session;
  }

  getCachedSessionFile() {
    return this.config.cachedSessionFile;
  }

  hasCredentials() {
    return !!(this.getUsername() && this.getPassword());
  }

  // a cached session that may be used instead of logging in
  hasUsableCachedSession() {
    return !!(this.useCachedSession() && this.getCachedSession());
  }

  // whether a MiCloud session can be had: with the credentials or a usable cached session
  canLogIn() {
    return this.hasCredentials() || this.hasUsableCachedSession();
  }

  _get(key) {
    const { device, global } = this.config;
    if (device && Object.keys(device).includes(key)) {
      return device[key];
    }
    if (global && Object.keys(global).includes(key)) {
      return global[key];
    }
    return null;
  }
}

module.exports = MiCloudConfig;
