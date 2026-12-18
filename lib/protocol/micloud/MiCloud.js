const crypto = require('crypto');
const https = require('https');
const fetch = require('node-fetch');
const randomstring = require('randomstring');
const querystring = require('querystring');
const Errors = require("../../utils/Errors.js");
const CustomCryptRC4 = require("./CustomCryptRC4.js");
const TimeUtils = require("../../utils/TimeUtils.js");
const Constants = require('../../constants/Constants.js');

const DEFAULT_EQUEST_TIMEOUT = 5000;

// Reuse a single keep-alive connection for the recurring MiCloud property requests (prop/get and
// prop/set run on every poll). Without this, each poll opens a new connection and triggers a fresh
// DNS lookup + TLS handshake for the Xiaomi API host. Login/discovery/download requests are
// infrequent and deliberately left without the agent. See issue #767.
const keepAliveAgent = new https.Agent({ keepAlive: true, keepAliveMsecs: 30000, maxSockets: 8 });

class MiCloud {
  constructor(logger) {
    this.logger = logger;

    this.username = null;
    this.password = null;
    this.ssecurity = null;
    this.userId = null;
    this.serviceToken = null;
    this.loginMethod = null;

    this.loginTimestamp = null;

    this.country = 'cn';
    this.requestTimeout = DEFAULT_EQUEST_TIMEOUT;
    this.useUnencryptedRequests = false;

    this.availableCountries = ['ru', 'us', 'tw', 'sg', 'cn', 'de', 'in', 'i2'];
    this.locale = 'en';

    this._cookieJar = {};

    // constants
    this.AGENT_ID = randomstring.generate({
      length: 13,
      charset: 'ABCDEF',
    });
    this.USERAGENT = this._generateUserAgent();
    this.CLIENT_ID = randomstring.generate({
      length: 6,
      charset: 'alphabetic',
      capitalization: 'uppercase',
    });
  }
  
  _generateUserAgent() {
    return `Android-7.1.1-1.0.0-ONEPLUS A3010-136-${this.AGENT_ID} APP/com.xiaomi.mihome APPV/10.5.201`;
  }

  isLoggedIn() {
    return !!this.serviceToken;
  }

  setCountry(country = 'cn') {
    if (!this.availableCountries.includes(country)) {
      throw new Error(`The country ${country} is not supported, list of supported countries is ${this.availableCountries.join(', ')}`);
    }
    this.country = country;
  }

  setRequestTimeout(timeout = DEFAULT_EQUEST_TIMEOUT) {
    if (!timeout || timeout < 2000) {
      timeout = 2000; // make sure we stay above 2000ms since those requests might take some time
    }
    this.requestTimeout = timeout;
  }

  setUseUnencryptedRequests(unencrypted = false) {
    this.useUnencryptedRequests = unencrypted;
  }

  async createQrLogin(locale = 'zh_CN') {
    this.logger.debug(`(MiCloud) Creating QR login session`);
    const url = new URL('https://account.xiaomi.com/longPolling/loginUrl');
    url.searchParams.set('_qrsize', '480');
    url.searchParams.set('qs', '?sid=xiaomiio&_json=true');
    url.searchParams.set('callback', 'https://sts.api.io.mi.com/sts');
    url.searchParams.set('_hasLogo', 'false');
    url.searchParams.set('sid', 'xiaomiio');
    url.searchParams.set('serviceParam', '');
    url.searchParams.set('_locale', locale);
    url.searchParams.set('_dc', String(Date.now()));

    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent': this.USERAGENT,
      },
    });
    const content = await res.text();
    this.logger.deepDebug(`(MiCloud) QR login session result: ${res.statusText} - ${content}`);

    if (!res.ok) {
      throw new Error(`QR login session request failed with status ${res.statusText}`);
    }

    const data = this._parseJson(content);
    if (!data.qr || !data.lp) {
      throw new Error('QR login session response is missing qr or lp URL');
    }

    return {
      qr: data.qr,
      lp: data.lp,
      loginUrl: data.loginUrl,
      timeout: data.timeout,
      timeInterval: data.timeInterval,
    };
  }

  async pollQrLogin(lpUrl) {
    this.logger.debug(`(MiCloud) Polling QR login session`);
    if (!lpUrl) {
      throw new Error('Missing QR login polling URL');
    }

    const url = new URL(lpUrl);
    url.searchParams.set('_', String(Date.now()));
    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent': this.USERAGENT,
      },
    });
    const content = await res.text();
    this.logger.deepDebug(`(MiCloud) QR login poll result: ${res.statusText} - ${content}`);

    if (!res.ok) {
      throw new Error(`QR login polling failed with status ${res.statusText}`);
    }

    const data = this._parseJson(content);
    if (data.ssecurity && data.userId && data.location) {
      return {
        success: true,
        ssecurity: data.ssecurity,
        userId: data.userId,
        cUserId: data.cUserId,
        passToken: data.passToken,
        location: data.location,
      };
    }

    return {
      success: false,
      code: data.code,
      desc: data.desc || data.description || data.message || data.status,
    };
  }

  async completeQrLogin(qrLoginData) {
    this.logger.debug(`(MiCloud) Completing QR login`);
    if (!qrLoginData || !qrLoginData.ssecurity || !qrLoginData.userId || !qrLoginData.location) {
      throw new Error('QR login data is incomplete');
    }

    this._cookieJar = {
      userId: qrLoginData.userId
    };
    if (qrLoginData.cUserId) {
      this._cookieJar.cUserId = qrLoginData.cUserId;
    }
    if (qrLoginData.passToken) {
      this._cookieJar.passToken = qrLoginData.passToken;
    }

    const {
      serviceToken
    } = await this._loginStep3(qrLoginData.location);
    this.ssecurity = qrLoginData.ssecurity;
    this.userId = qrLoginData.userId;
    this.serviceToken = serviceToken;
    this.loginMethod = Constants.LOGIN_METHOD.QR;
    this.loginTimestamp = Date.now();
    this.logger.debug(`(MiCloud) QR login successful!`);
  }


  getServiceToken() {
    if (this.isLoggedIn()) {
      return {
        ssecurity: this.ssecurity,
        userId: this.userId,
        serviceToken: this.serviceToken,
        timestamp: this.loginTimestamp,
        loggedInAt: TimeUtils.formatLocalTime(this.loginTimestamp),
        loginMethod: this.loginMethod || Constants.LOGIN_METHOD.UNKNOWN,
        // Include the IDs within the token so they persist across reboot
        agentId: this.AGENT_ID,
        clientId: this.CLIENT_ID
      };
    }
  }

  setServiceToken(tokenJson) {
    if (tokenJson) {
      const {
        ssecurity,
        userId,
        serviceToken,
        agentId,
        clientId,
        timestamp,
        loginMethod
      } = tokenJson;

      if (ssecurity && userId && serviceToken) {
        this.ssecurity = ssecurity;
        this.userId = userId;
        this.serviceToken = serviceToken;
        this.loginMethod = loginMethod || Constants.LOGIN_METHOD.UNKNOWN;
        if (typeof timestamp === 'number') {
          this.loginTimestamp = timestamp;
        }
        
        // Restore cached IDs after restarting host
        if (agentId && clientId) {
          this.AGENT_ID = agentId;
          this.CLIENT_ID = clientId;
          this.USERAGENT = this._generateUserAgent();
        }
      }
    }
  }

  async login(username, password) {
    this.logger.debug(`(MiCloud) Log in to MiCloud with username ${username}. Request timeout: ${this.requestTimeout} milliseconds.`);
    if (this.isLoggedIn()) {
      throw new Error(`You are already logged in with username ${this.username}. Login not required!`);
    }
    // Clear cookie jar to ensure a fresh session for each login attempt
    this._cookieJar = {};
    const {
      sign
    } = await this._loginStep1();
    const {
      ssecurity,
      userId,
      location
    } = await this._loginStep2(username, password, sign);
    const {
      serviceToken
    } = await this._loginStep3(sign.indexOf('http') === -1 ? location : sign);
    this.logger.debug(`(MiCloud) Login successful!`);
    this.username = username;
    this.password = password;
    this.ssecurity = ssecurity;
    this.userId = userId;
    this.serviceToken = serviceToken;
    this.loginMethod = Constants.LOGIN_METHOD.PASSWORD;
    this.loginTimestamp = Date.now();
  }

  async loginTwoFa(verifyUrl, ticket) {
    this.logger.debug(`(MiCloud) Login using 2FA ticket`);
    // Clear cookie jar to ensure a fresh session for each login attempt
    this._cookieJar = {};

    let locationToFollow = await this._verifyTicket(verifyUrl, ticket);

    this.logger.debug(`(MiCloud) Starting redirect chain by following the ticket location`);

    for (let i = 0; i < 10; i++) {
      this.logger.deepDebug(`-------------------------------------------------------------------`);
      this.logger.deepDebug(`(MiCloud) Redirect loop ${i}: Fetching from URL: ${locationToFollow}`);
      const response = await fetch(locationToFollow, {
        redirect: 'manual',
        headers: {
          'User-Agent': this.USERAGENT,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Cookie': this._cookieHeader(),
        }
      });

      this._storeSetCookies(response);

      this.logger.debug(`(MiCloud) Redirect loop ${i}: Response status: ${response.status}`);
      this.logger.deepDebug(`(MiCloud) Redirect loop ${i}: Response headers:\n${JSON.stringify(Object.fromEntries(response.headers.entries()), null, 2)}`);

      // prefer cookie jar values (but keep old parsing behavior intact)
      this.logger.debug(`(MiCloud) Processing cookie jar`);
      if (!this.serviceToken && this._cookieJar.serviceToken) {
        this.serviceToken = this._cookieJar.serviceToken;
        this.logger.debug(`(MiCloud) Found 'serviceToken' cookie`);
      }
      if (!this.userId && this._cookieJar.userId) {
        this.userId = this._cookieJar.userId;
        this.logger.debug(`(MiCloud) Found 'userId' cookie`);
      }

      // no really needed anymore, as the values are now retrieved by the code above, remowe if no issues will appear...
      // this.logger.debug(`(MiCloud) Processing 'set-cookie' header`);
      // const headers = response.headers.raw();
      // const cookies = headers['set-cookie'];
      // if (cookies && cookies.forEach) {
      //   cookies.forEach(cookieStr => {
      //     const cookie = cookieStr.split('; ')[0];
      //     const idx = cookie.indexOf('=');
      //     const key = cookie.substr(0, idx);
      //     const value = cookie.substr(idx + 1, cookie.length).trim();
      //     if (key === 'serviceToken') {
      //       this.serviceToken = value;
      //       this.logger.debug(`(MiCloud) Found 'serviceToken' cookie`);
      //     } else if (key === 'userId') {
      //       this.userId = value;
      //       this.logger.debug(`(MiCloud) Found 'userId' cookie`);
      //     }
      //   });
      // }

      if (!this.ssecurity && response.headers.has('extension-pragma')) {
        this.logger.debug(`(MiCloud) Processing 'extension-pragma' header`);
        const pragma = response.headers.get('extension-pragma');
        try {
          this.ssecurity = JSON.parse(pragma).ssecurity;
          this.logger.debug(`(MiCloud) Captured 'ssecurity' from extension-pragma header`);
        } catch (e) {
          this.logger.debug('Could not parse extension-pragma header as JSON', pragma);
        }
      }
      if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
        locationToFollow = new URL(response.headers.get('location'), locationToFollow).toString();
      } else {
        this.logger.debug(`(MiCloud) Redirect loop ${i}: End of redirect chain`);
        break;
      }
    }

    if (this.ssecurity && this.userId && this.serviceToken) {
      this.logger.debug(`(MiCloud) 2FA login successful!`);
      this.loginMethod = Constants.LOGIN_METHOD.PASSWORD_2FA;
      this.loginTimestamp = Date.now();
    } else {
      throw new Error(`2FA login failed! Did not find required data...`);
    }
  }

  logout() {
    if (!this.isLoggedIn()) {
      throw new Error('You are not logged in! Cannot log out!');
    }
    this.logger.debug(`(MiCloud) Logout from MiCloud for username ${this.username}`);
    this.username = null;
    this.password = null;
    this.ssecurity = null;
    this.userId = null;
    this.serviceToken = null;
    this.loginMethod = null;
    this.loginTimestamp = null;
    this._cookieJar = {};
    this.setCountry('cn');
  }

  refreshServiceToken() {
    this.logger.debug(`(MiCloud) Refreshing MiCloud service token for username ${this.username}`);
    this.ssecurity = null;
    this.userId = null;
    this.serviceToken = null;
    this.loginMethod = null;
    this.loginTimestamp = null;
    this.login(this.username, this.password);
  }

  async request(path, data) {
    if (this.useUnencryptedRequests) {
      return await this._requestUnencrypted(path, data);
    } else {
      return await this._requestEncrypted(path, data);
    }
  }

  async getDevices(deviceIds) {
    const req = deviceIds ? {
      dids: deviceIds,
    } : {
      getVirtualModel: false,
      getHuamiDevices: 0,
    };
    //  {"getVirtualModel":true,"getHuamiDevices":1,"get_split_device":false,"support_smart_home":true}
    const data = await this.request('/home/device_list', req);

    return data.result.list;
  }

  async getDevice(deviceId) {
    const req = {
      dids: [String(deviceId)]
    };
    const data = await this.request('/home/device_list', req);

    return data.result.list[0];
  }

  // this passes the commands to the device 1:1
  async miioCall(deviceId, method, params) {
    const req = {
      method,
      params
    };
    const data = await this.request(`/home/rpc/${deviceId}`, req);
    return data.result;
  }

  async getInterimFile(objectName, pro = false) {
    const response = await this.request(`/v2/home/get_interim_file_url${pro ? '_pro' : ''}`, { obj_name: objectName });
    if (!response.result || !response.result.url) {
      throw new Error(`MiCloud map lookup failed (code ${response.code}). Check the configured MiCloud country and session.`);
    }
    // The signed file URL needs no account cookies. Do not include it in errors/logs.
    try {
      const file = await fetch(response.result.url, { timeout: this.requestTimeout, size: 8 * 1024 * 1024 });
      if (!file.ok) {
        throw new Error();
      }
      return await file.buffer();
    } catch (err) {
      // no cause on purpose: the fetch error contains the signed file URL
      // eslint-disable-next-line preserve-caught-error
      throw new Error('MiCloud map download failed.');
    }
  }

  // the below methods always use miot protocol even for old device which does not support them locally
  async miotGetProps(params) {
    const req = {
      params
    };
    const data = await this.request(`/miotspec/prop/get`, req);
    return data.result;
  }

  async miotSetProps(params) {
    const req = {
      params
    };
    const data = await this.request(`/miotspec/prop/set`, req);
    return data.result;
  }

  async miotAction(params) {
    const req = {
      params
    };
    const data = await this.request(`/miotspec/action`, req);
    return data.result;
  }

  // --- private stuff ---
  async _requestUnencrypted(path, data) {
    if (!this.isLoggedIn()) {
      throw new Error('You are not logged in! Cannot make a request!');
    }
    const url = this._getApiUrl(this.country) + path;
    const params = {
      data: JSON.stringify(data),
    };
    const nonce = this._generateNonce();
    const signedNonce = this._signedNonce(this.ssecurity, nonce);
    const signature = this._generateSignature(path, signedNonce, nonce, params);
    const body = {
      _nonce: nonce,
      data: params.data,
      signature,
    };
    this.logger.deepDebug(`(MiCloud) Unencrypted request ${url} - ${JSON.stringify(body)}`);
    const res = await fetch(url, {
      agent: keepAliveAgent,
      method: 'POST',
      timeout: this.requestTimeout,
      headers: {
        'User-Agent': this.USERAGENT,
        'x-xiaomi-protocal-flag-cli': 'PROTOCAL-HTTP2',
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: [
          'sdkVersion=accountsdk-18.8.15',
          `deviceId=${this.CLIENT_ID}`,
          `userId=${this.userId}`,
          `yetAnotherServiceToken=${this.serviceToken}`,
          `serviceToken=${this.serviceToken}`,
          `locale=${this.locale}`,
          'channel=MI_APP_STORE'
        ].join('; '),
      },
      body: querystring.stringify(body),
    });

    if (!res.ok) {
      throw new Error(`Request error with status ${res.status} ${res.statusText}`);
    }

    const json = await res.json();

    if (json && !json.result && json.message && json.message.length > 0) {
      this.logger.debug(`(MiCloud) No result in response from MiCloud! Message: ${json.message}`);
    }

    return json;
  }

  async _requestEncrypted(path, data) {
    if (!this.isLoggedIn()) {
      throw new Error('You are not logged in! Cannot make a request!');
    }
    const url = this._getApiUrl(this.country) + path;
    const params = {
      data: JSON.stringify(data),
    };
    const nonce = this._generateNonce();
    const signedNonce = this._signedNonce(this.ssecurity, nonce);
    const body = this._generateRc4Body(url, signedNonce, nonce, params, this.ssecurity);
    this.logger.deepDebug(`(MiCloud) Encrypted request ${url} - ${JSON.stringify(data)}`);
    const res = await fetch(url, {
      agent: keepAliveAgent,
      method: 'POST',
      timeout: this.requestTimeout,
      headers: {
        'User-Agent': this.USERAGENT,
        'x-xiaomi-protocal-flag-cli': 'PROTOCAL-HTTP2',
        'Accept-Encoding': 'identity',
        'Content-Type': 'application/x-www-form-urlencoded',
        'MIOT-ENCRYPT-ALGORITHM': 'ENCRYPT-RC4',
        Cookie: [
          'sdkVersion=accountsdk-18.8.15',
          `deviceId=${this.CLIENT_ID}`,
          `userId=${this.userId}`,
          `yetAnotherServiceToken=${this.serviceToken}`,
          `serviceToken=${this.serviceToken}`,
          `locale=${this.locale}`,
          'channel=MI_APP_STORE'
        ].join('; '),
      },
      body: querystring.stringify(body)
    });

    if (!res.ok) {
      throw new Error(`Request error with status ${res.status} ${res.statusText}`);
    }

    const responseText = await res.text();
    const decryptedText = this._decryptRc4(signedNonce, responseText);
    const json = JSON.parse(decryptedText);

    if (json && !json.result && json.message && json.message.length > 0) {
      this.logger.debug(`(MiCloud) No result in response from MiCloud! Message: ${json.message}`);
    }

    return json;
  }

  _getApiUrl(country) {
    country = country.trim().toLowerCase();
    return `https://${country === 'cn' ? '' : `${country}.`}api.io.mi.com/app`;
  }

  _parseJson(str) {
    if (str.indexOf('&&&START&&&') === 0) {
      str = str.replace('&&&START&&&', '');
    }
    const jsonpMatch = str.match(/^[^(]+\((.*)\);?$/s);
    if (jsonpMatch) {
      str = jsonpMatch[1];
    }
    return JSON.parse(str);
  }

  _generateSignature(path, _signedNonce, nonce, params) {
    const exps = [];
    exps.push(path);
    exps.push(_signedNonce);
    exps.push(nonce);

    const paramKeys = Object.keys(params);
    paramKeys.sort();
    for (let i = 0, {
        length
      } = paramKeys; i < length; i++) {
      const key = paramKeys[i];
      exps.push(`${key}=${params[key]}`);
    }

    return crypto
      .createHmac('sha256', Buffer.from(_signedNonce, 'base64'))
      .update(exps.join('&'))
      .digest('base64');
  }

  _generateNonce() {
    const buf = Buffer.allocUnsafe(12);
    buf.write(crypto.randomBytes(8).toString('hex'), 0, 'hex');
    buf.writeInt32BE(parseInt(Date.now() / 60000, 10), 8);
    return buf.toString('base64');
  }

  _signedNonce(ssecret, nonce) {
    const s = Buffer.from(ssecret, 'base64');
    const n = Buffer.from(nonce, 'base64');
    return crypto.createHash('sha256').update(s).update(n).digest('base64');
  }

  _generateRc4Body(url, signedNonce, nonce, params, ssecurity) {
    params['rc4_hash__'] = this._generateEncSignature(url, 'POST', signedNonce, params);
    for (const [key, value] of Object.entries(params)) {
      params[key] = this._encryptRc4(signedNonce, value);
    }
    params['signature'] = this._generateEncSignature(url, 'POST', signedNonce, params);
    params['ssecurity'] = ssecurity;
    params['_nonce'] = nonce;
    return params;
  }

  _generateEncSignature(url, method, signedNonce, params) {
    const signatureArr = [];
    signatureArr.push(method.toUpperCase());
    signatureArr.push(url.split('com')[1].replace('/app/', '/'));
    const paramKeys = Object.keys(params);
    paramKeys.sort();
    for (let i = 0, {
        length
      } = paramKeys; i < length; i++) {
      const key = paramKeys[i];
      signatureArr.push(`${key}=${params[key]}`);
    }
    signatureArr.push(signedNonce);
    const signatureStr = signatureArr.join('&');
    return crypto.createHash('sha1').update(signatureStr).digest('base64');
  }

  _encryptRc4(password, payload) {
    let k = Buffer.from(password, 'base64');
    //----------## crypto rc4 ##----------
    //Since nodejs v18.x.x, rc4 seems deaprecated in crypto? due to a new openssl?
    //let cipher = crypto.createCipheriv('rc4', k, '');
    //cipher.update(new Buffer(1024));
    //return cipher.update(payload).toString('base64');
    //----------## crypto end ##----------
    // for now lets use a custom rc4 implementation
    let cipher = CustomCryptRC4.create(k, 1024);
    return cipher.encode(payload);
  }

  _decryptRc4(password, payload) {
    let k = Buffer.from(password, 'base64');
    let p = Buffer.from(payload, 'base64');
    //----------## crypto rc4 ##----------
    //Since nodejs v18.x.x, rc4 seems deaprecated in crypto? due to a new openssl?
    //let decipher = crypto.createDecipheriv('rc4', k, '');
    //decipher.update(new Buffer(1024));
    //return decipher.update(p).toString();
    //----------## crypto end ##----------
    // for now lets use a custom rc4 implementation
    let decipher = CustomCryptRC4.create(k, 1024);
    return decipher.decode(p);
  }

  async _loginStep1() {
    const url = 'https://account.xiaomi.com/pass/serviceLogin?sid=xiaomiio&_json=true';
    const res = await fetch(url);

    const content = await res.text();
    const {
      statusText
    } = res;
    this.logger.debug(`(MiCloud) Login step 1`);
    this.logger.deepDebug(`(MiCloud) Login step 1 result: ${statusText} - ${content}`);

    if (!res.ok) {
      throw new Error(`Response step 1 error with status ${statusText}`);
    }

    const data = this._parseJson(content);

    if (!data._sign) {
      throw new Error('Login step 1 failed');
    }

    return {
      sign: data._sign,
    };
  }

  async _loginStep2(username, password, sign) {
    const formData = querystring.stringify({
      hash: crypto
        .createHash('md5')
        .update(password)
        .digest('hex')
        .toUpperCase(),
      _json: 'true',
      sid: 'xiaomiio',
      callback: 'https://sts.api.io.mi.com/sts',
      qs: '%3Fsid%3Dxiaomiio%26_json%3Dtrue',
      _sign: sign,
      user: username,
    });

    const url = 'https://account.xiaomi.com/pass/serviceLoginAuth2';
    const res = await fetch(url, {
      method: 'POST',
      body: formData,
      headers: {
        'User-Agent': this.USERAGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: [
          'sdkVersion=accountsdk-18.8.15',
          `deviceId=${this.CLIENT_ID};`
        ].join('; '),
      },
    });

    const content = await res.text();
    const {
      statusText
    } = res;
    this.logger.debug(`(MiCloud) Login step 2`);
    this.logger.deepDebug(`(MiCloud) Login step 2 result: ${statusText} - ${content}`);

    if (!res.ok) {
      throw new Error(`Response step 2 error with status ${statusText}`);
    }

    const {
      ssecurity,
      userId,
      location,
      notificationUrl,
    } = this._parseJson(content);

    if (!ssecurity && notificationUrl) {
      throw new Errors.TwoFactorRequired(notificationUrl);
    }

    if (!ssecurity || !userId || !location) {
      throw new Error('Login step 2 failed');
    }

    this.ssecurity = ssecurity; // Buffer.from(data.ssecurity, 'base64').toString('hex');
    this.userId = userId;
    return {
      ssecurity,
      userId,
      location,
    };
  }

  async _loginStep3(location) {
    const url = location;
    const res = await fetch(url, {
      headers: {
        'User-Agent': this.USERAGENT,
        Cookie: this._cookieHeader(),
      },
    });

    const content = await res.text();
    const {
      statusText
    } = res;
    this.logger.debug(`(MiCloud) Login step 3`);
    this.logger.deepDebug(`(MiCloud) Login step 3 result: ${statusText} - ${content}`);

    if (!res.ok) {
      throw new Error(`Response step 3 error with status ${statusText}`);
    }

    const headers = res.headers.raw();
    const cookies = headers['set-cookie'];
    let serviceToken;
    if (!cookies || !cookies.forEach) {
      throw new Error('Login step 3 failed: no Set-Cookie header found');
    }
    cookies.forEach(cookieStr => {
      const cookie = cookieStr.split('; ')[0];
      const idx = cookie.indexOf('=');
      const key = cookie.substr(0, idx);
      const value = cookie.substr(idx + 1, cookie.length).trim();
      if (key === 'serviceToken') {
        serviceToken = value;
      }
    });
    this._storeSetCookies(res);
    if (!serviceToken) {
      throw new Error('Login step 3 failed');
    }
    return {
      serviceToken,
    };
  }

  async _verifyTicket(verifyUrl, ticket) {
    this.logger.debug(`(MiCloud) Verifying 2FA ticket`);

    const path = 'fe/service/identity/authStart';
    if (!verifyUrl || !verifyUrl.includes(path)) {
      throw new Error('Invalid verify URL');
    }

    if (!ticket) {
      throw new Error('Missing 2FA ticket');
    }

    const listUrl = verifyUrl.replace(path, 'identity/list');
    let listRes = await fetch(listUrl);
    const listContent = await listRes.text();

    if (!listRes.ok) {
      const {
        statusText
      } = listRes;
      throw new Error(`Response identity list fetch error with status ${statusText}`);
    }

    this._storeSetCookies(listRes);

    this.logger.debug(`(MiCloud) Fetched 2FA identity list`);

    // Validate that the required identity_session cookie was actually set
    if (Object.keys(this._cookieJar).length === 0 || !Object.hasOwn(this._cookieJar, 'identity_session')) {
      throw new Error('Invalid response. Could not find identity session cookie');
    }

    let listData = this._parseJson(listContent);
    this.logger.deepDebug(`(MiCloud) 2FA fetch identity list result: ${JSON.stringify(listData)}`);

    const apiMap = {
      4: '/identity/auth/verifyPhone',
      8: '/identity/auth/verifyEmail',
    };

    const flag = listData.flag ?? 4;
    const apiPath = apiMap[flag];
    if (!apiPath) {
      throw new Error('Invalid response. Missing or invalid API flag in response');
    }

    this.logger.debug(`(MiCloud) Got 2FA API path: ${apiPath}`);

    const postUrl = new URL(`https://account.xiaomi.com${apiPath}`);
    postUrl.searchParams.set('_dc', String(Date.now()));

    const postData = new URLSearchParams({
      ticket,
      trust: 'true',
      _json: 'true',
      _flag: flag
    });

    const verifyResponse = await fetch(postUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Cookie': this._cookieHeader(),
        'Accept': 'application/json',
        'x-requested-with': 'XMLHttpRequest'
      },
      body: postData.toString(),
    });

    this._storeSetCookies(verifyResponse);

    const verifyContent = await verifyResponse.text();
    this.logger.deepDebug(`(MiCloud) 2FA ticket verification content: ${verifyContent}`);

    const verifyData = this._parseJson(verifyContent);

    if ((verifyData.code === 0) && verifyData.location) {
      this.logger.debug(`(MiCloud) 2FA ticket verification successful`);
      this.logger.deepDebug(`(MiCloud) 2FA ticket verification result: ${verifyData.code} - ${verifyData.location}`);
      return verifyData.location;
    } else {
      const errorDescription = verifyData.desc || verifyData.tips || 'Unknown error';
      throw new Error(`2FA verification failed: ${errorDescription} (Code: ${verifyData.code})`);
    }

  }

  // --- cookie jar helpers ---
  _storeSetCookies(res) {
    try {
      const raw = res.headers && typeof res.headers.raw === 'function' ? res.headers.raw() : {};
      const setCookies = raw && raw['set-cookie'] ? raw['set-cookie'] : [];
      if (!setCookies || !setCookies.length) return;

      setCookies.forEach(cookieStr => {
        const cookie = cookieStr.split(';')[0];
        const idx = cookie.indexOf('=');
        if (idx > 0) {
          const key = cookie.substr(0, idx).trim();
          const value = cookie.substr(idx + 1).trim();
          this._cookieJar[key] = value;
        }
      });
    } catch (e) {
      this.logger.deepDebug(`(MiCloud) Cookie Jar - Error parsing cookie. Reason: ${e.message}`);
    }
  }

  _cookieHeader(extraPairs = []) {
    const parts = [
      'sdkVersion=accountsdk-18.8.15',
      `deviceId=${this.CLIENT_ID}`
    ];

    for (const [k, v] of Object.entries(this._cookieJar)) {
      parts.push(`${k}=${v}`);
    }

    if (extraPairs && extraPairs.length) {
      extraPairs.forEach(p => parts.push(p));
    }

    return parts.join('; ');
  }
  // -------------------------------

}

module.exports = MiCloud;
