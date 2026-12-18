const EventEmitter = require('events');
const fs = require('fs').promises;
const path = require('path');
const MiioProtocol = require('./miio/MiioProtocol.js');
const MiioDiscovery = require('./miio/MiioDiscovery.js');
const MiCloud = require('./micloud/MiCloud.js');
const MiCloudConfig = require('./micloud/MiCloudConfig.js');
const MiCloudReachability = require('./micloud/MiCloudReachability.js');
const MiCloudSession = require('./micloud/MiCloudSession.js');
const Constants = require('../constants/Constants.js');
const Transport = require('../constants/Transport.js');
const Connection = require('../constants/Connection.js');
const Errors = require('../utils/Errors.js');
const TimeUtils = require('../utils/TimeUtils.js');

const COMMAND_GET = 'get_properties';
const COMMAND_SET = 'set_properties';
const COMMAND_ACTION = 'action';

// How a MiotDevice reaches the device: over the local network (miIO) or through the MiCloud.
// It connects the way set with setConnection, sends the requests that way and keeps what it
// learned about the device (device info, MiCloud device info). It knows nothing about the spec
// or the properties; MiotDevice does.
//
// Emits MiotConnection.CONNECTED every time a connection (local or MiCloud) is set up.
class MiotConnection extends EventEmitter {
  static CONNECTED = 'connected';

  constructor(ip, token, deviceId, name, logger) {
    super();
    this.ip = ip; // the address in use; local discovery can change it
    this.token = token;
    this.deviceId = deviceId;
    this.name = name;
    this.logger = logger;

    this.miioProtocol = new MiioProtocol(this.logger);
    this.miioProtocol.updateDevice(this.ip, { token: this.token });
    this.localConnected = false;
    this.localDiscovery = false;
    this.discoveryFallbackReported = false;

    this.miCloud = undefined;
    this.miCloudConfig = new MiCloudConfig();
    this.miCloudDeviceInfo = {};
    this.miCloudReachability = new MiCloudReachability(this.logger);
    this.miCloudTimeoutLimit = Constants.DEFAULT_POLLING_INTERVAL; // a MiCloud request must not take longer than a poll
    this.isMiCloudRequired = false;
    this.connection = null; // a Connection constant, null: the device decides (requiresMiCloud or forceMiCloud)
    this.autoLocal = null; // Connection.AUTO: whether the local connection worked (null: not tried yet)
  }

  /*----------========== SETTINGS ==========----------*/
  // the MiCloud request timeout is capped to this (the polling interval)
  setMiCloudTimeoutLimit(ms) {
    this.miCloudTimeoutLimit = ms;
  }

  // { global, device, cachedSession, cachedSessionFile }; a new session is written into this object
  setMiCloudConfig(newMiCloudConfig = {}) {
    this.miCloudConfig = new MiCloudConfig(newMiCloudConfig);
  }
  // How requests reach the device, a Connection constant. Set it before the device starts; null
  // lets the device decide (the MiCloud when the model requires it or forceMiCloud is set).
  // The MiCloud can still be used for metadata (spec names, map files) with any connection.
  setConnection(connection = null) {
    if (connection !== null && !Object.values(Connection).includes(connection)) {
      throw new Error(`Unknown connection: ${connection}`);
    }
    this.connection = connection;
    this.autoLocal = null;
  }
  getConnection() {
    return this.connection;
  }
  requiresMiCloud() {
    return this.isMiCloudRequired;
  }
  setRequiresMiCloud(required = false) {
    this.isMiCloudRequired = required;
  }
  setLocalDiscovery(enabled = false) {
    this.localDiscovery = enabled === true;
  }

  /*----------========== STATE ==========----------*/
  getIp() {
    return this.ip;
  }

  getDeviceId() {
    return this.deviceId;
  }

  // the model the device reports the way it is connected, null when it reported none
  getModel() {
    const deviceInfo = this.shouldUseMiCloud() ? this.getCloudDeviceInfo() : this.getDeviceInfo();
    return deviceInfo && deviceInfo.model ? deviceInfo.model : null;
  }

  // how requests reach the device, a Transport constant
  getRequestTransport() {
    return this.shouldUseMiCloud() && this.isConnectedToCloud() ? Transport.CLOUD : Transport.LOCAL;
  }
  // general
  isConnected() {
    if (this.shouldUseMiCloud()) {
      return this.isConnectedToCloud();
    }
    return this.isConnectedToLocalDevice();
  }
  //local
  isConnectedToLocalDevice() {
    return this.localConnected;
  }
  isConnectedToCloud() {
    return this.isLoggedIntoMiCloud() && !!this.getCloudDeviceInfo();
  }
  // micloud
  shouldUseMiCloud() {
    if (this.connection === Connection.LOCAL || (this.connection === Connection.AUTO && this.autoLocal === true)) {
      return false;
    }
    if (this.connection === Connection.CLOUD) {
      return true;
    }
    return this.requiresMiCloud() || this.miCloudConfig.isForced();
  }
  isLoggedIntoMiCloud() {
    return this.miCloud && this.miCloud.isLoggedIn();
  }
  getDeviceInfo() {
    return this.miioProtocol.getDevice(this.ip).deviceInfo;
  }
  getCloudDeviceInfo() {
    return this.miCloudDeviceInfo;
  }
  getFirmwareRevision() {
    if (this.isConnectedToCloud()) {
      if (this.getCloudDeviceInfo().extra) {
        return this.getCloudDeviceInfo().extra.fw_version;
      }
    }
    if (this.isConnectedToLocalDevice()) {
      return this.getDeviceInfo().fw_ver;
    }
    return "unknown";
  }
  // whether the device answers: connected over the local network, or online in the MiCloud
  async isReachable() {
    if (this.getRequestTransport() === Transport.LOCAL && this.isConnectedToLocalDevice()) {
      return true;
    }
    return this._isReachableThroughMiCloud();
  }
  async _isReachableThroughMiCloud(force = false) {
    if (this.isConnectedToCloud()) {
      return this.getCloudDeviceInfo().isOnline !== false;
    }
    if (!this.getDeviceId() || !this.miCloudConfig.canLogIn()) {
      return false;
    }

    return this.miCloudReachability.isReachable(this.getDeviceId(), this._createMiCloudSession(), force);
  }

  /*----------========== CONNECT ==========----------*/
  disconnect() {
    this.localConnected = false;
    // if required, also refresh the micloud connection
    if (this.shouldUseMiCloud() && this.isLoggedIntoMiCloud()) {
      this.miCloud.logout();
    }
  }

  // report a local discovery fallback again in the next failure streak
  resetDiscoveryFallbackReport() {
    this.discoveryFallbackReported = false;
  }

  // Connects to the device once, without polling, the way set with setConnection. Throws when it
  // fails. With Connection.AUTO the local connection is tried first: when it works the device stays
  // local, when it fails the device is connected the usual way from then on.
  async connect() {
    if (this.connection === Connection.AUTO && this.autoLocal === null) {
      try {
        await this._connectToLocalDevice();
        this.autoLocal = true;
      } catch (err) {
        this.autoLocal = false;
        throw err;
      }
    } else if (this.shouldUseMiCloud()) {
      await this._connectToCloudDevice();
    } else {
      await this._connectToLocalDevice();
    }
  }
  async _connectToLocalDevice() {
    if (!this.isConnectedToLocalDevice()) {
      const lastAddress = this.ip;
      let result;
      // Where the connection failed decides the hint in the connection failure warning.
      let phase = 'handshake';
      try {
        if (this.localDiscovery) {
          // Keep controller/config IP untouched: existing accessory UUIDs use it.
          // Only this runtime destination follows the device around the LAN.
          try {
            this.ip = await MiioDiscovery.discoverAddress(this.deviceId);
          } catch (error) {
            this.logger.debug(`Local discovery unavailable; trying last address: ${error.message}`);
            if (!this.discoveryFallbackReported) {
              this.discoveryFallbackReported = true;
              this.logger.info(`Local discovery did not find the device on this network; using the last known ip ${this.ip}.`);
            }
          }
          // Re-handshake even at a previously used address after a disconnect.
          this.miioProtocol.updateDevice(this.ip, { token: this.token, _serverStampTime: 0 });
        }
        const handshakeDone = await this.miioProtocol.handshake(this.ip);
        phase = 'identity';
        if (this.localDiscovery && String(this.miioProtocol.getDevice(this.ip).did) !== String(this.deviceId)) {
          throw new Error('Local device ID mismatch; refusing to use this address');
        }
        // The handshake is skipped when the device answered in the last 120 s, so a
        // device that just dropped off the network fails here without the token being
        // at fault. Only blame the token when a handshake actually ran.
        phase = handshakeDone === false ? 'unanswered' : 'info';
        result = await this._getLocalDeviceInfo();
      } catch (error) {
        // Unauthenticated discovery must not replace the last usable fallback.
        if (this.localDiscovery) this.ip = lastAddress;
        if (error && typeof error === 'object') error.miotConnectPhase = phase;
        throw error;
      }
      if (this.localDiscovery) this.logger.info(`Local discovery authenticated device at ${this.ip}`);
      this.localConnected = true;
      this.logger.info(`Device found! Setting up miot device from local connection!`);
      await this._localDeviceSetup();
      this.logger.info(`Connected to device: ${result.model}`);
      this.emit(MiotConnection.CONNECTED);
    }
  }
  async _getLocalDeviceInfo() {
    return this.miioProtocol.getInfo(this.ip);
  }
  async _localDeviceSetup() {
    // log some basic device info
    this.logger.debug(`Device firmware: ${this.getFirmwareRevision()}`);
    this.logger.deepDebug(`Full device info: \n${JSON.stringify(this.getDeviceInfo(), null, 2)}`);

    //  retrieve the deviceId from the device
    if (!this.getDeviceId()) {
      this.deviceId = String(this.miioProtocol.getDevice(this.ip).did); // returns did as number, so convert o string

      if (this.getDeviceId()) {
        this.logger.info(`Did not specified. Got did: ${this.getDeviceId()} from device!`);
      }
    }

    this._validateDid();
  }
  async _connectToCloudDevice() {
    if (this.isConnectedToCloud()) {
      return;
    }

    if (!this.miCloudConfig.hasCredentials() && !this.miCloudConfig.useCachedSession()) {
      throw new Errors.MissingMiCloudCredentials();
    }

    this._ensureMiCloudClient();
    let usedCachedSession = false;
    if (this.miCloudConfig.hasUsableCachedSession()) {
      const cachedSession = this.miCloudConfig.getCachedSession();
      this.logger.info(`Using cached session for MiCloud connection! Session login time: ${TimeUtils.getSessionLoginTime(cachedSession)}; login method: ${cachedSession.loginMethod || Constants.LOGIN_METHOD.UNKNOWN}`);
      this.miCloud.setServiceToken(cachedSession);
      usedCachedSession = true;
    } else {
      if (this.miCloudConfig.useCachedSession() && !this.miCloudConfig.hasCredentials()) {
        this.logger.info(`No cached MiCloud session found! Cannot fallback to login as credentials are missing...`);
        throw new Errors.MissingMiCloudCredentials();
      }
      if (this.miCloudConfig.useCachedSession()) {
        this.logger.info(`No cached MiCloud session found! Will try to login using the provided credentials...`);
      }
      this.logger.info(`Log in to MiCloud!`);
      await this.miCloud.login(this.miCloudConfig.getUsername(), this.miCloudConfig.getPassword());
      await this._saveCachedMiCloudSession();
    }

    const setupCloudDevice = async () => {
      this.logger.debug(`Using server country: ${this.miCloudConfig.getCountry()}`);
      this.miCloud.setCountry(this.miCloudConfig.getCountry());
      this.logger.info(`Successfully connected to MiCloud! Setting up miot device from MiCloud connection!`);
      await this._cloudDeviceSetup();
      this.logger.info(`Connected to device: ${this.getModel()}`);
      this.emit(MiotConnection.CONNECTED);
    };

    try {
      await setupCloudDevice();
    } catch (err) {
      const cannotRefresh = !usedCachedSession ||
        !this.miCloudConfig.hasCredentials() ||
        err instanceof Errors.MissingDeviceId ||
        err instanceof Errors.DeviceNotFound ||
        err instanceof Errors.DeviceNotOnline ||
        err instanceof Errors.TwoFactorRequired;
      if (cannotRefresh) {
        this.logger.debug(`Connection to MiCloud device failed!`);
        this.logger.deepDebug(err.stack);
        throw err;
      }

      this.logger.warn(`Cached MiCloud session failed. Refreshing it with configured MiCloud credentials and retrying once.`);
      this.logger.deepDebug(err.stack);
      try {
        if (this.miCloud.isLoggedIn()) {
          this.miCloud.logout();
        }
      } catch (logoutErr) {
        this.logger.debug(`Could not reset MiCloud login before refresh: ${logoutErr.message}`);
      }
      this.logger.info(`Log in to MiCloud!`);
      await this.miCloud.login(this.miCloudConfig.getUsername(), this.miCloudConfig.getPassword());
      await this._saveCachedMiCloudSession();
      await setupCloudDevice();
    }
  }
  async _cloudDeviceSetup() {
    // when no device id specified try to retrieve the deviceId from the device
    if (!this.getDeviceId()) {
      this.logger.info(`DeviceId not specified but is required for a MiCloud connection! Trying to connect to the device using a local connection and get the deviceId!`);
      await this._connectToLocalDevice();
    }

    // validate that we have a deviceId
    this._validateDid();

    // fetch the cloud device info
    await this._fetchCloudDeviceInfoDevice();

    // check if the device is online, soft warning that the device is not online
    if (!this.getCloudDeviceInfo().isOnline) {
      this.logger.warn(`The device with deviceId ${ this.getDeviceId() } is not online! Device must be online for proper synchronization!`);
    }
  }
  async _fetchCloudDeviceInfoDevice() {
    this.logger.debug(`Fetching device info from the MiCloud!`);
    let result = await this.miCloud.getDevice(this.getDeviceId());
    if (result != undefined) {
      this.miCloudDeviceInfo = result;
      this.logger.debug(`Got device info from MiCloud: \n${JSON.stringify(result, null, 2)}`);
    } else {
      throw new Errors.DeviceNotFound(this.getDeviceId(), this.miCloudConfig.getCountry());
    }
  }
  _validateDid() {
    //make sure did is in a string format, if not then correct, did must be of type string for micloud request else cloud will respond with -8 "data type not valid"
    if (this.getDeviceId() && !this._isString(this.getDeviceId())) {
      this.logger.debug(`Did is not of type string. Converting to string!`);
      this.deviceId = String(this.getDeviceId());
    }

    // make sure that we have the deviceId
    if (!this.getDeviceId()) {
      if (this.shouldUseMiCloud()) {
        throw new Errors.MissingDeviceId(this.name);
      } else {
        // just a soft warning since local device the control works also without did
        this.logger.warn(`Could not find deviceId for ${this.name}! This may cause issues! Please specify a deviceId in the 'config.json' file!`);
      }
    }
  }
  _ensureMiCloudClient() {
    if (this.miCloud) {
      return;
    }

    this.miCloud = new MiCloud(this.logger);
    let requestTimeout = parseInt(this.miCloudConfig.getTimeout());
    if (requestTimeout) {
      requestTimeout = requestTimeout > this.miCloudTimeoutLimit ? this.miCloudTimeoutLimit : requestTimeout; // make sure we do not exceed polling interval
      this.miCloud.setRequestTimeout(requestTimeout);
    }
    this.miCloud.setUseUnencryptedRequests(this.miCloudConfig.useUnencryptedRequests());
  }
  async _saveCachedMiCloudSession() {
    if (!this.miCloudConfig.useCachedSession() || !this.miCloudConfig.getCachedSessionFile() || !this.miCloud || !this.miCloud.isLoggedIn()) {
      return;
    }

    const serviceToken = this.miCloud.getServiceToken();
    if (!serviceToken) {
      return;
    }

    const cacheFile = this.miCloudConfig.getCachedSessionFile();
    try {
      await fs.mkdir(path.dirname(cacheFile), { recursive: true });
      await fs.writeFile(cacheFile, JSON.stringify(serviceToken), 'utf8');
      this.miCloudConfig.setCachedSession(serviceToken);
      this.logger.info(`Saved cached MiCloud session for future use.`);
    } catch (err) {
      this.logger.warn(`Could not save cached MiCloud session: ${err.message}`);
    }
  }

  /*----------========== MICLOUD METADATA ==========----------*/
  async getMiCloudFile(objectName) {
    if (!this.miCloudConfig.canLogIn()) {
      throw new Errors.MissingMiCloudCredentials();
    }
    return this._createMiCloudSession().run(miCloud => miCloud.getInterimFile(objectName));
  }
  async withMiCloudSession(operation) {
    if (!this.miCloudConfig.canLogIn()) {
      throw new Errors.MissingMiCloudCredentials();
    }
    return this._createMiCloudSession().run(cloud => {
      cloud.setUseUnencryptedRequests(this.miCloudConfig.useUnencryptedRequests());
      return operation(cloud);
    });
  }
  // a temporary session beside the device control (map files, room data, reachability)
  _createMiCloudSession() {
    return new MiCloudSession(this.miCloudConfig, this.logger);
  }

  /*----------========== REQUESTS ==========----------*/
  async getMiotProperties(params = []) {
    if (this.getRequestTransport() === Transport.CLOUD) {
      return this.miCloud.miotGetProps(params);
    } else if (this.isConnectedToLocalDevice()) {
      return this.miioProtocol.send(this.ip, COMMAND_GET, params);
    } else {
      throw new Error(`Not connected to device!`);
    }
  }
  async setMiotProperties(params = []) {
    if (this.getRequestTransport() === Transport.CLOUD) {
      return this.miCloud.miotSetProps(params);
    } else if (this.isConnectedToLocalDevice()) {
      return this.miioProtocol.send(this.ip, COMMAND_SET, params);
    } else {
      throw new Error(`Not connected to device!`);
    }
  }
  async miotAction(param = {}) {
    if (this.getRequestTransport() === Transport.CLOUD) {
      return this.miCloud.miotAction(param);
    } else if (this.isConnectedToLocalDevice()) {
      return this.miioProtocol.send(this.ip, COMMAND_ACTION, param);
    } else {
      throw new Error(`Not connected to device!`);
    }
  }
  // Sends any miIO method to the device, the way the device is connected. Returns the raw answer.
  async miotSend(methodName, params = []) {
    if (this.getRequestTransport() === Transport.CLOUD) {
      return this.miCloud.miioCall(this.getDeviceId(), methodName, params);
    } else if (this.isConnectedToLocalDevice()) {
      return this.miioProtocol.send(this.ip, methodName, params);
    } else {
      throw new Error(`Not connected to device!`);
    }
  }

  /*----------========== HELPERS ==========----------*/
  // a device that does not know a method answers with an error (JSON-RPC "method not found")
  isUnknownLocalMethodError(err) {
    return !this.shouldUseMiCloud() &&
      this.isConnectedToLocalDevice() &&
      !!err && (err.code === -32601 || String(err.message).includes('unknown_method'));
  }
  isUnknownLocalMethodResponse(response) {
    return !this.shouldUseMiCloud() &&
      this.isConnectedToLocalDevice() &&
      typeof response === 'string' &&
      response.includes('unknown_method');
  }
  _isString(object) {
    if (typeof object === 'string' || object instanceof String) {
      return true;
    }
    return false;
  }
}

module.exports = MiotConnection;
