const EventEmitter = require('events');
const MiotSpecFetcher = require('../spec/MiotSpecFetcher.js');
const MiotSpec = require('../spec/MiotSpec.js');
const MiotConnection = require('./MiotConnection.js');
const Constants = require('../constants/Constants.js');
const Events = require('../constants/Events.js');
const Errors = require("../utils/Errors.js");
const MiCloudUtils = require('./micloud/MiCloudUtils.js');

const ALL_PROP_REQUEST_DEFAULT_CHUNK_SIZE = 14;
const MAX_POLL_RETRIES = 4;

// DEVICES: http://miot-spec.org/miot-spec-v2/instances?status=all
// device types: http://miot-spec.org/miot-spec-v2/spec/devices
// service types: http://miot-spec.org/miot-spec-v2/spec/services

// Miot subcommand response codes
// | 0 | Success |
// | 1 | Request received, but the operation has not been completed yet |
// | -4001 | Unreadable attribute |
// | -4002 | Attribute is not writable |
// | -4003 | Properties, methods, events do not exist |
// | -4004 | Other internal errors |
// | -4005 | Attribute value error |
// | -4006 | Method in parameter error |
// | -4007 | did error


class MiotDevice extends EventEmitter {
  constructor(ip, token, deviceId, model, name, logger) {
    super();

    this.model = model; // the configured or cached model, the connected device can report another one
    this.name = name;
    this.logger = logger;

    if (!ip) {
      this.logger.error(`ip required!`);
    }

    if (!token) {
      this.logger.error(`token required!`);
    }

    // how the device is reached (local network or MiCloud)
    this.connection = new MiotConnection(ip, token, deviceId, name, logger);
    this.connection.on(MiotConnection.CONNECTED, () => {
      this._validateModel();
      this.emit(Events.MIOT_DEVICE_CONNECTED, this);
    });
    this.connection.on(MiotConnection.DISCONNECTED, () => {
      this._clearTimeoutAndInterval();
      this.logger.debug('Device diconnected!');
      this.emit(Events.MIOT_DEVICE_DISCONNECTED, this);
    });
    this.connection.on(MiotConnection.PROPERTIES_PUSHED, params => this._applyPushedProperties(params));
    this.connection.on(MiotConnection.EVENT_PUSHED, params => this._applyPushedEvent(params));

    //device spec
    this.spec = new MiotSpec(this.logger);

    //config
    this.actionParamsEncoder = null;
    this.propertyReader = null;

    // prepare the variables
    this.pollingInterval = Constants.DEFAULT_POLLING_INTERVAL;
    this.updateDevicePropertiesInterval = undefined;
    this.pollRetries = 0;
    this.propertyPollingUnsupported = false;
    this.started = false; // set by identify() and startPropertyPolling(), cleared by stop()
    this.allPropRequestChunkSize = ALL_PROP_REQUEST_DEFAULT_CHUNK_SIZE;
    this.propertiesToMonitor = [];

    this.reducedPollingInterval = null;
  }


  /*----------========== CONNECTION ==========----------*/

  identify() {
    this.started = true;
    if (this.model && this.model.length > 0) {
      this.logger.info(`Model known: ${this.model}!`);
      this.emit(Events.MIOT_DEVICE_IDENTIFIED, this); // we have model info so we already know what device we are dealing with
    } else {
      this.logger.info(`Model unknown! Starting device discovery!`);
      this._identifyDevice();
    }
  }

  startPropertyPolling() {
    this.started = true;
    if (this.isConnected()) {
      this._startPropertyPolling();
    } else {
      this._connectToDeviceAndPoll();
    }
  }

  // Stops the property polling, the reconnect retries and the LAN push updates, e.g. when
  // Homebridge shuts down. A request that is still running cannot start them again;
  // identify() or startPropertyPolling() starts the device again.
  stop() {
    this.started = false;
    this.connection.stopRetrying();
    this._clearTimeoutAndInterval();
    this.connection.stopPushUpdates({ unsubscribe: true }); // tell the device to stop pushing
  }

  // Stops the device for good and closes its connection, e.g. after a one-off check. It cannot be
  // started again afterwards.
  destroy() {
    this.stop();
    this.connection.destroy();
  }

  isStarted() {
    return this.started;
  }

  // Sets property values that a device class read another way (e.g. with a model specific method)
  // and reports them like a property poll. values: [{ siid, piid, value }]
  updatePropertyValues(values = [], { initial = false } = {}) {
    this._setPropertyValues(values);
    this.emit(initial ? Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE : Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, this);
  }

  // A device class that reads its state another way (e.g. with a model specific method) registers
  // a reader: async () => [{ siid, piid, value }], which throws when the device does not answer.
  // The property polling then calls it instead of get_properties and keeps everything else: the
  // interval, the retries, the reconnect after failed polls and the events. Set after the polling
  // stopped as unsupported, it starts the polling again. null: get_properties again.
  setPropertyReader(reader) {
    this.propertyReader = reader || null;
    if (this.propertyReader && this.propertyPollingUnsupported) {
      this.propertyPollingUnsupported = false;
      if (this.started && this.isConnected()) {
        this._startPropertyPolling();
      }
    }
  }


  /*----------========== CONNECTION (delegated to MiotConnection) ==========----------*/

  // { global, device, cachedSession, cachedSessionFile }; a new session is written into this object
  setMiCloudConfig(miCloudConfig) { this.connection.setMiCloudConfig(miCloudConfig); }
  // a Connection constant, set before the device starts; null: the device decides
  setConnection(connection) { this.connection.setConnection(connection); }
  setRequiresMiCloud(required) { this.connection.setRequiresMiCloud(required); }
  setLocalDiscovery(enabled) { this.connection.setLocalDiscovery(enabled); }
  setLocalSubscribe(enabled) { this.connection.setLocalSubscribe(enabled); }
  isLocalSubscribeEnabled() { return this.connection.isLocalSubscribeEnabled(); }
  // connects once, without polling (see MiotConnection.connect)
  connect() { return this.connection.connect(); }
  getDeviceId() { return this.connection.getDeviceId(); }
  getFirmwareRevision() { return this.connection.getFirmwareRevision(); }
  getRequestTransport() { return this.connection.getRequestTransport(); }
  shouldUseMiCloud() { return this.connection.shouldUseMiCloud(); }
  isConnected() { return this.connection.isConnected(); }
  isConnectedToLocalDevice() { return this.connection.isConnectedToLocalDevice(); }
  isReachable() { return this.connection.isReachable(); }
  getMiCloudFile(objectName) { return this.connection.getMiCloudFile(objectName); }
  withMiCloudSession(operation) { return this.connection.withMiCloudSession(operation); }
  // the generic escape hatch: sends any miIO method the way the device is connected and returns
  // the raw answer (executeMethod also checks it)
  miotSend(methodName, params) { return this.connection.miotSend(methodName, params); }


  /*----------========== SETTINGS ==========----------*/

  getPollingInterval() {
    return this.pollingInterval;
  }

  setPollingInterval(newPollingInterval = Constants.DEFAULT_POLLING_INTERVAL) {
    if (newPollingInterval >= 1000) {
      this.pollingInterval = newPollingInterval;
      this.connection.setMiCloudTimeoutLimit(newPollingInterval);
    }
  }

  getPropertiesToMonitor() {
    return this.propertiesToMonitor || [];
  }

  setPropertiesToMonitor(propsToMonitor = []) {
    propsToMonitor = Array.isArray(propsToMonitor) ? propsToMonitor : [];
    this.propertiesToMonitor = [];
    if (propsToMonitor.length > 0) {
      this.propertiesToMonitor = propsToMonitor.filter(prop => this._canMonitorProperty(prop));
    }
  }

  addPropertyToMonitor(miotProp) {
    const propToMonitor = this.getProperty(miotProp);
    //if length 0 then we already monitoring all properties so no need to add
    if (this._canMonitorProperty(propToMonitor) && this.propertiesToMonitor && this.propertiesToMonitor.length !== 0 && !this.propertiesToMonitor.includes(propToMonitor.getName())) {
      this.propertiesToMonitor.push(propToMonitor.getName());
    }
  }

  getAllPropRequestChunkSize() {
    return this.allPropRequestChunkSize || ALL_PROP_REQUEST_DEFAULT_CHUNK_SIZE;
  }

  setAllPropRequestChunkSize(chunkSize = ALL_PROP_REQUEST_DEFAULT_CHUNK_SIZE) {
    if (chunkSize < 1) {
      chunkSize = 1;
    }
    if (chunkSize > ALL_PROP_REQUEST_DEFAULT_CHUNK_SIZE) {
      chunkSize = ALL_PROP_REQUEST_DEFAULT_CHUNK_SIZE;
    }
    this.allPropRequestChunkSize = chunkSize;
  }

  setMiotSpec(miotSpec) {
    if (miotSpec) {
      this.spec.setRaw(miotSpec);
    }
  }

  // encoder(action, paramValues, transport) returns the "in" of the action request, transport is a Transport constant
  setActionParamsEncoder(encoder = null) {
    this.actionParamsEncoder = typeof encoder === 'function' ? encoder : null;
  }

  encodeActionParams(action, paramValues = [], transport = this.getRequestTransport()) {
    return this.actionParamsEncoder ? this.actionParamsEncoder(action, paramValues, transport) : action.toProtocolParams(paramValues);
  }


  /*----------========== DEVICE CONTROL ==========----------*/

  async pollProperties() {
    if (this.isConnected()) {
      await this.requestAllProperties();
      this.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, this);
      this.logger.deepDebug(`Device properties updated: \n${this.getBeautifiedAllPropNameValues()}`);
    } else {
      throw new Error('Device not connected');
    }
  }

  async fetchMiotSpec(forceFetch = false) {
    if (!this.getMiotSpec() || forceFetch) {
      this.logger.info(`Fetching device miot spec by model: ${this.getModel()}`);
      const result = await MiotSpecFetcher.fetchMiotSpecByModel(this.getModel(), true);
      this._processMiotSpecFetchResult(result);
    }
    return this.getMiotSpec();
  }

  async fetchMiotSpecFromUrl(specUrl, forceFetch = false) {
    if (!this.getMiotSpec() || forceFetch) {
      this.logger.info(`Fetching device miot spec from url: ${specUrl}`);
      const result = await MiotSpecFetcher.fetchMiotSpecFromUrl(specUrl, true);
      this._processMiotSpecFetchResult(result);
    }
    return this.getMiotSpec();
  }


  /*----------========== INFO ==========----------*/

  // the model the connected device reports, otherwise the configured or cached one
  getModel() {
    return this.connection.getModel() || this.model;
  }

  //spec
  getMiotSpec() {
    return this.spec.getRaw();
  }

  getRawType() {
    return this.spec.getRawType();
  }

  getSpecType() {
    return this.spec.getSpecType();
  }

  getDescription() {
    return this.spec.getDescription();
  }


  /*----------========== GENERAL DEVICE CONNECTION ==========----------*/

  async _identifyDevice() {
    try {
      if (await this.connection.connectWithRetry()) {
        await this._identfiyDeviceInternal(this.connection.getModel());
      }
    } catch (err) {
      this._stopOnError(err, 'device identify');
    }
  }

  // connects (with wait: after one reconnect interval) and starts the property polling
  async _connectToDeviceAndPoll({ wait = false } = {}) {
    if (!this.started) return;
    try {
      if (await this.connection.connectWithRetry({ wait })) {
        this._startPropertyPolling();
      }
    } catch (err) {
      this._stopOnError(err, 'connection');
    }
  }

  // errors a retry cannot fix (ErrorUtils.isNonRecoverableError)
  _stopOnError(err, actionName) {
    this.logger.error(err);
    this.logger.error(`Stopping ${ actionName }! Missing or invalid required information!`);
  }

  _disconnect() {
    this.connection.disconnect();
  }


  /*----------========== INTERNAL HELPERS ==========----------*/

  _getReconnectTimeoutSeconds() {
    return this.connection.getReconnectInterval() / 1000;
  }

  _runTimeoutAction(actionFunc) {
    if (!this.started) return;
    this.currentRunningTimeout = setTimeout(() => {
      actionFunc();
    }, this.connection.getReconnectInterval());
  }

  _clearTimeoutAndInterval() {
    clearTimeout(this.currentRunningTimeout);
    this.currentRunningTimeout = undefined;
    clearInterval(this.updateDevicePropertiesInterval);
    this.updateDevicePropertiesInterval = undefined;
  }

  async _identfiyDeviceInternal(foundDeviceModel) {
    if (foundDeviceModel) {
      if (!this.model) {
        this.model = foundDeviceModel;
        this.logger.info(`Device identified! Model: ${foundDeviceModel}`);
        this.emit(Events.MIOT_DEVICE_IDENTIFIED, this);
      }
    } else {
      throw new Errors.UnknownDeviceModel();
    }
  }

  _validateModel() {
    if (this.model && this.model !== this.getModel()) {
      this.logger.debug(`Found device model ${this.getModel()} does not match specified model ${this.model}! Some services might not work correctly!`);
    }
  }


  /*----------========== DEVICE LIFECYCLE ==========----------*/

  // pushed values and events from the LAN push updates (MiotConnection.startPushUpdates)
  _applyPushedProperties(params) {
    const pushed = [];
    for (const param of params) {
      if (!param || param.siid === undefined || param.piid === undefined) continue;
      const property = this.getPropertyById(`${param.siid}.${param.piid}`);
      if (!property) {
        this.logger.deepDebug(`Ignoring pushed value for unknown property ${param.siid}.${param.piid}: ${JSON.stringify(param.value)}`);
        continue;
      }
      property.updateInternalValue(param.value);
      pushed.push({ property, value: param.value });
    }
    if (pushed.length > 0) {
      this.logger.deepDebug(`Pushed property values: ${pushed.map(item => `${item.property.getName()}=${JSON.stringify(item.value)}`).join(', ')}`);
      // emitted for every pushed value, also unchanged ones: momentary values such
      // as a button press repeat the same value
      this.emit(Events.MIOT_DEVICE_PROPERTIES_PUSHED, pushed);
    }
  }

  _applyPushedEvent(params) {
    const event = this.getEventById(`${params.siid}.${params.eiid}`);
    if (!event) {
      this.logger.deepDebug(`Ignoring unknown pushed event ${params.siid}.${params.eiid}: ${JSON.stringify(params.arguments)}`);
      return;
    }
    const args = (Array.isArray(params.arguments) ? params.arguments : []).map(arg => ({
      piid: arg.piid,
      property: this.getPropertyById(`${params.siid}.${arg.piid}`),
      value: arg.value
    }));
    this.logger.debug(`Device event ${event.getName()}${args.length > 0 ? `: ${args.map(arg => `${arg.property ? arg.property.getName() : arg.piid}=${JSON.stringify(arg.value)}`).join(', ')}` : ''}`);
    this.emit(Events.MIOT_DEVICE_EVENT_OCCURRED, event, args);
  }

  async _startPropertyPolling() {
    if (this.propertyPollingUnsupported) {
      this.logger.warn(`Property polling is disabled because this device does not support local MIOT property polling.`);
      return;
    }
    if (!this.updateDevicePropertiesInterval) {

      // initial properties fetch
      const shouldStartPolling = await this._doInitialPropertiesFetch();
      if (!shouldStartPolling) {
        return;
      }

      // start device property polling
      this._pollDeviceProperties();
      if (this.started) {
        this.connection.startPushUpdates();
      }
    } else {
      this.logger.info(`Property polling is already in running!`);
    }
  }

  async _doInitialPropertiesFetch() {
    this.logger.info(`Doing initial property fetch.`);
    try {
      // initial properties fetch
      await this.requestAllProperties();
      // on initial connection log the retrieved properties
      this.logger.debug(`Got initial device properties: \n${this.getBeautifiedAllPropNameValues()}`);
      this.emit(Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, this);
      return true;
    } catch (err) {
      if (err instanceof Errors.UnsupportedLocalMiotPropertyPolling) {
        this._stopPropertyPollingAsUnsupported(err);
        return false;
      }
      this.logger.debug(`Error on initial property request! ${err}`);
      return true;
    }
  }

  _pollDeviceProperties() {
    if (!this.started) return;
    this.logger.info(`Starting property polling.`);
    this.updateDevicePropertiesInterval = setInterval(async () => {
      try {
        await this.pollProperties();
        this.pollRetries = 0;
      } catch (err) {
        if (err instanceof Errors.UnsupportedLocalMiotPropertyPolling) {
          this._stopPropertyPollingAsUnsupported(err);
          return;
        }
        this.pollRetries++;
        this.logger.debug(`Poll failed ${this.pollRetries} times!`);
        if (this.updateDevicePropertiesInterval && this.pollRetries >= MAX_POLL_RETRIES) {
          let warnMsg = `Poll failed ${this.pollRetries} times in a row! Stopping polling and trying to reconnect! Reason: ${err}`;
          this.pollRetries = 0;
          if (err instanceof Errors.DeviceNotOnline) { // no need to disconnect when device is not online, just retry after some time
            this.logger.debug(warnMsg); // hide the device offline message behind debug as this is expected!
            this._restartPolling();
          } else {
            this.logger.warn(warnMsg);
            this._reconnectAndRestartPolling();
          }
        } else {
          this.logger.debug(`Poll failed! ${err}`);
          this._checkIfPollingIntervalReductionIsNecessary(err);
        }
      }
    }, this.pollingInterval);
  }

  _checkIfPollingIntervalReductionIsNecessary(err) {
    //if we have a 'user ack timeout' response from device then most likley the device is spammed by to many commands, so let's reduce the polling interval
    if (!this.reducedPollingInterval && err && err.message && err.message.includes("user ack timeout")) {
      this.reducedPollingInterval = this.pollingInterval * 2;
      this.pollingInterval = this.reducedPollingInterval;
    }
  }

  // the device class decides what to do (AbstractDevice.propertyPollingUnsupported)
  _stopPropertyPollingAsUnsupported(err) {
    this.propertyPollingUnsupported = true;
    this.pollRetries = 0;
    this._clearTimeoutAndInterval();
    this.logger.debug(`${err.message} Stopping property polling.`);
    this.emit(Events.MIOT_DEVICE_PROPERTY_POLLING_UNSUPPORTED, err);
  }

  _restartPolling() {
    this._clearTimeoutAndInterval();
    this.logger.debug(`Restarting polling in ${ this._getReconnectTimeoutSeconds() } seconds...`);
    this._runTimeoutAction(this._pollDeviceProperties.bind(this));
  }

  _reconnectAndRestartPolling() {
    this._disconnect();
    this.logger.debug(`Reconnecting and restarting polling in ${ this._getReconnectTimeoutSeconds() } seconds...`);
    this._connectToDeviceAndPoll({ wait: true });
  }


  /*----------========== MICLOUD CONFIG ==========----------*/
  /*----------========== MIOT SPEC ==========----------*/

  _processMiotSpecFetchResult(result) {
    this.setMiotSpec(result);
    this.logger.info(`Successfully got device miot spec!`);
    this.logger.info(`Spec device type: ${this.getSpecType()} description: ${this.getDescription()}`);
    this.logger.deepDebug(`Miot spec: ${JSON.stringify(result, null, 2)}`);
    this.emit(Events.MIOT_DEVICE_SPEC_FETCHED, this);
  }


  /*----------========== METADATA (delegated to MiotSpec) ==========----------*/

  // services
  createService(siid, type, description) { return this.spec.createService(siid, type, description); }
  createServiceBySpec(serviceSpec) { return this.spec.createServiceBySpec(serviceSpec); }
  createServiceByString(specString) { return this.spec.createServiceByString(specString); }
  getServiceById(siid) { return this.spec.getServiceById(siid); }
  getServiceByType(type) { return this.spec.getServiceByType(type); }
  getAllServicesByType(type) { return this.spec.getAllServicesByType(type); }
  hasServiceWithId(siid) { return this.spec.hasServiceWithId(siid); }
  hasServiceWithType(type) { return this.spec.hasServiceWithType(type); }
  getAllServices() { return this.spec.getAllServices(); }
  getAllServiceTypes() { return this.spec.getAllServiceTypes(); }

  // properties
  addProperty(name, siid, piid, type, description, format, access, unit, valueRange, valueList) { return this.spec.addProperty(name, siid, piid, type, description, format, access, unit, valueRange, valueList); }
  addPropertyBySpec(name, propSpec) { return this.spec.addPropertyBySpec(name, propSpec); }
  addPropertyByString(name, specString) { return this.spec.addPropertyByString(name, specString); }
  hasProperty(miotProp) { return this.spec.hasProperty(miotProp); }
  hasPropertyByName(propName) { return this.spec.hasPropertyByName(propName); }
  hasPropertyById(propId) { return this.spec.hasPropertyById(propId); }
  getProperty(miotProp) { return this.spec.getProperty(miotProp); }
  getPropertyByName(propName) { return this.spec.getPropertyByName(propName); }
  getPropertyById(propId) { return this.spec.getPropertyById(propId); }
  findPropertyByType(propType) { return this.spec.findPropertyByType(propType); }
  getAllProperties() { return this.spec.getAllProperties(); }
  getAllPropertyNames() { return this.spec.getAllPropertyNames(); }

  getBeautifiedAllPropNameValues() {
    // only readable properties
    let readablePropNames = this.getAllPropertyNames().filter(name => this.getPropertyByName(name).isReadable());
    let propNameValues = readablePropNames.map(name => this.getPropertyByName(name).getNameValueString());
    return JSON.stringify(propNameValues, null, 2);
  }

  // actions
  addAction(name, siid, aiid, type, description, inDef) { return this.spec.addAction(name, siid, aiid, type, description, inDef); }
  addActionBySpec(name, actionSpec) { return this.spec.addActionBySpec(name, actionSpec); }
  addActionByString(name, specString) { return this.spec.addActionByString(name, specString); }
  hasAction(miotAction) { return this.spec.hasAction(miotAction); }
  hasActionByName(actionName) { return this.spec.hasActionByName(actionName); }
  hasActionById(actionId) { return this.spec.hasActionById(actionId); }
  hasActions() { return this.spec.hasActions(); }
  getAction(miotAction) { return this.spec.getAction(miotAction); }
  getActionByName(actionName) { return this.spec.getActionByName(actionName); }
  getActionById(actionId) { return this.spec.getActionById(actionId); }
  findActionByType(actionType) { return this.spec.findActionByType(actionType); }
  getAllActions() { return this.spec.getAllActions(); }
  getAllActionNames() { return this.spec.getAllActionNames(); }

  // events
  addEvent(name, siid, eiid, type, description, argumentsDef) { return this.spec.addEvent(name, siid, eiid, type, description, argumentsDef); }
  addEventBySpec(name, eventSpec) { return this.spec.addEventBySpec(name, eventSpec); }
  addEventByString(name, specString) { return this.spec.addEventByString(name, specString); }
  hasEvent(miotEvent) { return this.spec.hasEvent(miotEvent); }
  hasEventByName(eventName) { return this.spec.hasEventByName(eventName); }
  hasEventById(eventId) { return this.spec.hasEventById(eventId); }
  hasEvents() { return this.spec.hasEvents(); }
  getEvent(miotEvent) { return this.spec.getEvent(miotEvent); }
  getEventByName(eventName) { return this.spec.getEventByName(eventName); }
  getEventById(eventId) { return this.spec.getEventById(eventId); }
  findEventByType(evenType) { return this.spec.findEventByType(evenType); }
  getAllEvents() { return this.spec.getAllEvents(); }
  getAllEventNames() { return this.spec.getAllEventNames(); }
  /*----------========== PROTOCOL ==========----------*/

  // properties
  // seems like there is a limit on how many props the device can process at once, observed a limit of 16
  // for this reason we are going to split all props into chunks and do sepearte requests for each chunk
  async requestAllProperties() {
    if (this.isConnected()) {
      if (this.propertyReader) {
        return [await this._readPropertiesWithReader()];
      }
      let propNameChunks = this._getAllReadablePropNameChunks();
      this.logger.debug(`Preparing property poll!`);
      this.logger.debug(`Splitting properties into chunks. Number of chunks: ${propNameChunks.length}. Chunk size: ${this.getAllPropRequestChunkSize()}`);
      this.logger.deepDebug(`Chunks:  ${JSON.stringify(propNameChunks, null, 1)}`);
      // Request the chunks sequentially rather than all at once. Sending every chunk in parallel can
      // overwhelm slower devices, which then reject some requests with -30012 "busy". See issue #773.
      let results = [];
      for (const propChunk of propNameChunks) {
        results.push(await this.requestPropertyChunk(propChunk));
      }
      return results;
    } else {
      return this._createErrorPromise(`Cannot poll all properties! Device not connected!`);
    }
  }

  async requestPropertyChunk(propKeys) {
    if (!propKeys) {
      return this._createErrorPromise(`Cannot request property chunk values! No property keys specified!`);
    }
    if (!this.isConnected()) {
      return this._createErrorPromise(`Cannot request property chunk values! Device not connected!`);
    }
    if (this.propertyReader) {
      await this._readPropertiesWithReader();
      return Object.fromEntries(propKeys.map(key => [key, this.getPropertyByName(key).getValue()]));
    }
    let protcolProps = propKeys.map(key => this.getPropertyByName(key).getReadProtocolObjForDid(this.getDeviceId()));
    let result;
    try {
      result = await this.connection.getMiotProperties(protcolProps);
    } catch (err) {
      if (this.connection.isUnknownLocalMethodError(err)) {
        throw new Errors.UnsupportedLocalMiotPropertyPolling(this.getModel());
      }
      throw err;
    }
    // if no response or response empty then throw an error so that the the poll will fail
    if (!result || result.length === 0) {
      throw new Error(`No response or response empty!`);
    }
    if (!Array.isArray(result)) {
      if (this.connection.isUnknownLocalMethodResponse(result)) {
        throw new Errors.UnsupportedLocalMiotPropertyPolling(this.getModel());
      }
      throw new Error(`Invalid property response from device. Expected array but received: ${JSON.stringify(result)}`);
    }
    this.logger.deepDebug(`Successfully updated property chunk! RAW: ${JSON.stringify(result)}`);
    // all good, process the data
    const obj = {};
    for (let i = 0; i < result.length; i++) {
      this._updatePropertyValueFromDevice(obj, propKeys[i], result[i]);
    }
    return obj;
  }

  // the values of the registered property reader, set on the properties
  async _readPropertiesWithReader() {
    const values = await this.propertyReader();
    if (!Array.isArray(values)) {
      throw new Error(`Invalid answer of the property reader. Expected an array but received: ${JSON.stringify(values)}`);
    }
    this.logger.deepDebug(`Read the properties with the property reader! Values: ${JSON.stringify(values)}`);
    this._setPropertyValues(values);
    return values;
  }

  // set property
  // Sets the property on the device. Returns the response, throws when the device did not accept it.
  async setProperty(prop, value) {
    if (!prop) {
      throw new Error(`Missing property! Cannot set the value!`);
    }
    if (!this.isConnected()) {
      throw new Error(`Cannot set property ${prop.getName()} to value ${value}! Device not connected!`);
    }
    let propDef = prop.getWriteProtocolObjForDid(this.getDeviceId(), value);
    this.logger.deepDebug(`Set ${prop.getName()} property request! RAW: ${JSON.stringify(propDef)}`);
    const result = await this.connection.setMiotProperties([propDef]);
    const response = Array.isArray(result) ? result[0] : result;
    if (this._isResponseValid(response)) {
      this.logger.debug(`Successfully set property ${prop.getName()} to value ${value}! Response: ${JSON.stringify(result)}`);
      prop.updateInternalValue(value); // do not wait for poll, update the local prop and notifiy listeners after successful set
      this.emit(Events.MIOT_DEVICE_PROPERTY_VALUE_SET, prop);
      return result;
    }
    throw new Error(`Error while setting property ${prop.getName()} to value ${value}! Invalid response. Response: ${JSON.stringify(result)}`);
  }

  // actions
  // Executes the action on the device. Returns the result, throws when the device did not accept it.
  async executeAction(action, paramValues = []) {
    if (!action) {
      throw new Error(`Missing action! Cannot execute action request!`);
    }
    if (!this.isConnected()) {
      throw new Error(`Cannot execute action ${action.getName()} with params ${JSON.stringify(paramValues)}! Device not connected!`);
    }
    let actionDef = action.getProtocolAction(this.getDeviceId(), this.encodeActionParams(action, paramValues), false);
    this.logger.deepDebug(`Send action! RAW: ${JSON.stringify(actionDef)}`);
    const result = await this.connection.miotAction(actionDef);
    action.setLastResult(result);
    if (this._isResponseValid(result)) {
      this.logger.debug(`Successfully executed action ${action.getName()} with params ${JSON.stringify(paramValues)}! Result: ${JSON.stringify(result)}`);
      this.emit(Events.MIOT_DEVICE_ACTION_EXECUTED, action);
      return result;
    }
    throw new Error(`Error while executing action ${action.getName()} with params ${JSON.stringify(paramValues)}! Invalid response from device. Response: ${JSON.stringify(result)}`);
  }

  // Executes a miIO method on the device. Returns the result, throws when the device does not know the method.
  async executeMethod(methodName, paramValues = []) {
    if (!methodName) {
      throw new Error(`Missing method! Cannot execute method request!`);
    }
    if (!this.isConnected()) {
      throw new Error(`Cannot execute method ${methodName} with params ${JSON.stringify(paramValues)}! Device not connected!`);
    }
    this.logger.deepDebug(`Executing method! Method: ${methodName} Params: ${JSON.stringify(paramValues)}`);
    const result = await this.miotSend(methodName, paramValues);
    if (result != null && !JSON.stringify(result).includes('unknown_method')) {
      this.logger.debug(`Successfully executed method ${methodName} with params ${JSON.stringify(paramValues)}! Result: ${JSON.stringify(result)}`);
      this.emit(Events.MIOT_DEVICE_METHOD_EXECUTED, methodName);
      return result;
    } else {
      throw new Error(`Error while executing method ${methodName} with params ${JSON.stringify(paramValues)}! Invalid response from device. Response: ${JSON.stringify(result)}`);
    }
  }


  /*----------========== PROTOCOL CALLS ==========----------*/
  /*----------========== PROTOCOL HELPERS ==========----------*/

  _canMonitorProperty(miotProp) {
    let tmpProp = this.getProperty(miotProp);
    if (tmpProp && tmpProp.isReadable()) {
      return true;
    }
    return false;
  }

  _getPropKeysToMonitor() {
    let tmpPropKeysToMonitor = this.getPropertiesToMonitor();
    if (!tmpPropKeysToMonitor || tmpPropKeysToMonitor.length === 0) {
      tmpPropKeysToMonitor = this.getAllPropertyNames();
    }
    return tmpPropKeysToMonitor;
  }

  // get only properties which are reabadle
  _getReadablePropsToMonitor() {
    let tmpReadablePropsToMonitor = {};
    this._getPropKeysToMonitor().forEach((key) => {
      let tmpProp = this.getPropertyByName(key);
      if (tmpProp && tmpProp.isReadable()) {
        tmpReadablePropsToMonitor[key] = tmpProp;
      }
    });
    return tmpReadablePropsToMonitor;
  }

  // split all readable props into smaller chunks
  _getAllReadablePropNameChunks() {
    let propertyChunks = [];
    const allReadableProps = this._getReadablePropsToMonitor();
    const readablePropNames = Object.keys(allReadableProps);
    for (let i = 0; i < readablePropNames.length; i += this.getAllPropRequestChunkSize()) {
      let propChunk = readablePropNames.slice(i, i + this.getAllPropRequestChunkSize());
      propertyChunks.push(propChunk);
    }
    return propertyChunks;
  }

  // values: [{ siid, piid, value }], unknown properties and undefined values are skipped
  _setPropertyValues(values) {
    for (const { siid, piid, value } of values) {
      const property = this.getPropertyById(`${siid}.${piid}`);
      if (property && value !== undefined) {
        property.updateInternalValue(value);
      }
    }
  }

  // updates the property value with the value retrieved from the device
  _updatePropertyValueFromDevice(result, propName, response) {
    if (this._isResponseValid(response)) {
      this.getPropertyByName(propName).updateInternalValue(response.value);
      result[propName] = response.value;
    } else {
      this.logger.debug(`Error while parsing response from device for property ${propName}. Response: ${JSON.stringify(response)}`);
    }
  }

  _isResponseValid(response) {
    // "code" == 0 -> request was successful
    if (response && response.code === 0) {
      return true;
    }

    // on some devices no "code" is send back in the response altrough the request was successful (only for getting properties, actions and property setters does not send back a value)
    if (response && response.code == null && response.value != null) {
      return true;
    }

    // code -704042011 -> device offline for cloud devices
    if (response && MiCloudUtils.isDeviceOfflineResponseCode(response.code)) {
      throw new Errors.DeviceNotOnline(this.getDeviceId());
    }

    return false;
  }


  /*----------========== HELPERS ==========----------*/

  _createErrorPromise(msg) {
    return new Promise((resolve, reject) => {
      reject(new Error(msg));
    }).catch(err => {
      this.logger.debug(err);
    });
  }


}

module.exports = MiotDevice;
