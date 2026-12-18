const EventEmitter = require('events');
const Events = require('../constants/Events.js');
const Constants = require('../constants/Constants.js');
const MiotProtocolUtils = require('../utils/MiotProtocolUtils.js');

// action types: http://miot-spec.org/miot-spec-v2/spec/actions

class MiotAction extends EventEmitter {
  constructor(name, siid, aiid, type, description, inDef) {
    super();

    this.name = name || null;
    this.siid = MiotProtocolUtils.validateMiotId(siid);
    this.aiid = MiotProtocolUtils.validateMiotId(aiid);
    this.type = type || '';
    this.description = description || '';
    this.inDef = inDef || [];
    this.out = [];
    this.lastResult = {};

    if (this.siid === null || this.aiid === null) {
      throw new Error(`Failed to create miot action! Invalid or missing service id and/or action id! siid: ${siid} aiid: ${aiid}`);
    }
  }


  /*----------========== SETTER/GETTERS ==========----------*/

  getName() {
    return this.name;
  }

  getId() {
    return this.aiid;
  }

  getServiceId() {
    return this.siid;
  }

  getRawType() {
    return this.type;
  }

  getType() {
    return this.type.split(':')[3] || '';
  }

  getDescription() {
    return this.description;
  }

  setOut(out = []) {
    this.out = out;
  }

  getOut() {
    return this.out;
  }

  setLastResult(lastResult = {}) {
    this.lastResult = lastResult;
    if (this.lastResult && this.lastResult.code === 0) {
      if (this.lastResult.out) {
        this.setOut(this.lastResult.out);
      }
      this.emit(Events.ACTION_EXECUTED, this);
    }
  }

  getLastResult() {
    return this.lastResult;
  }


  /*----------========== PROTOCOL ==========----------*/

  getProtocolAction(deviceId, params = [], parseParams = true) {
    if (!deviceId) {
      throw new Error(`Cannot create protocol action object. Missing device id!`);
    }

    if (this.siid === null || this.aiid === null) {
      throw new Error(`Cannot create protocol action object. Invalid siid or aiid!`);
    }

    let protocolAction = {};
    protocolAction.did = deviceId;
    protocolAction.siid = this.siid;
    protocolAction.aiid = this.aiid;
    protocolAction.in = parseParams ? this._parseParamsForProtocol(params) : params;
    return protocolAction;
  }


  /*----------========== HELPERS ==========----------*/

  // the values as named inputs: [{piid, value}]
  toProtocolParams(paramValues = []) {
    return this._parseParamsForProtocol(paramValues);
  }


  /*----------========== INTERNAL HELPERS ==========----------*/

  _parseParamsForProtocol(paramValues = []) {
    let params = [];
    if (paramValues && Array.isArray(paramValues) && paramValues.length > 0) {
      paramValues.forEach((param, i) => {
        let newParam = {};
        if (this._isObject(param)) {
          newParam.piid = param.piid;
          newParam.value = param.value;
        } else if (this.inDef[i]) {
          newParam.piid = this.inDef[i];
          newParam.value = param;
        }
        if (newParam.piid && newParam.value !== null && newParam.value !== undefined) {
          params.push(newParam);
        }
      });
    }
    return params;
  }

  _isObject(obj) {
    return typeof obj === 'object' && obj !== null;
  }

}

module.exports = MiotAction;
