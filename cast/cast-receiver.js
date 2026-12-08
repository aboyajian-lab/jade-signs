/*!
 * Jade screen cast — TV receiver module.
 * Load after cast/peerjs.min.js. Defines window.JadeCast.
 *
 *   JadeCast.initReceiver({ room, videoEl, onCode, onStatus, onStart, onEnd })
 *   JadeCast.destroy()
 *   JadeCast.version
 *
 * The TV registers with the signaling service under the id
 * "<idPrefix><room>-<code>" (e.g. jadewh-cast-conference-482913). Only someone
 * who can read the code off this TV can reach it. One share at a time; any key
 * press on the TV ends a share. See cast/README.md.
 */
(function () {
  'use strict';

  var VERSION = '1.0.0';

  var DEFAULTS = {
    displayUrl: 'jadewh.com/cast',
    rooms: { conference: 'Conference Room', coworking: 'Coworking Room', leasing: 'Leasing Office' },
    signaling: { host: '0.peerjs.com', port: 443, path: '/', secure: true, key: 'peerjs', idPrefix: 'jadewh-cast-' },
    iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }],
    turnCredentialsUrl: '',
    turnCredentialsTimeoutMs: 4000,
    iceTransportPolicy: 'all',
    maxSessionMinutes: 240,
    idleCodeHours: 12,
    connectTimeoutSeconds: 12,
    dropGraceSeconds: 10
  };

  // Where this script lives, so cast-config.json is found next to it from any page.
  var SCRIPT_BASE = (function () {
    try {
      var s = document.currentScript && document.currentScript.src;
      if (s) return s.replace(/[^/]*(\?.*)?$/, '');
    } catch (e) { /* ignore */ }
    return 'cast/';
  })();

  /* ------------------------------------------------------------------ utils */

  function log() {
    try {
      var a = Array.prototype.slice.call(arguments);
      a.unshift('[JadeCast]');
      console.log.apply(console, a);
    } catch (e) { /* ignore */ }
  }

  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

  function merge(base, over) {
    var out = {};
    var k;
    for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
    if (!isObj(over)) return out;
    for (k in over) {
      if (!Object.prototype.hasOwnProperty.call(over, k) || k.charAt(0) === '_') continue;
      out[k] = isObj(base[k]) && isObj(over[k]) ? merge(base[k], over[k]) : over[k];
    }
    return out;
  }

  function fetchJson(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var t = setTimeout(function () {
        if (done) return;
        done = true;
        try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ }
        reject(new Error('timeout'));
      }, timeoutMs);
      fetch(url, { cache: 'no-store', credentials: 'omit', signal: ctl ? ctl.signal : undefined })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (j) { if (!done) { done = true; clearTimeout(t); resolve(j); } })
        .catch(function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }

  function sameOrigin(url) {
    try { return new URL(url, location.href).origin === location.origin; } catch (e) { return false; }
  }

  // Config: defaults < cast-config.json (or same-origin ?config=) < ?signal=local < options.config
  function loadConfig(optionConfig) {
    var params = new URLSearchParams(location.search);
    var cfgUrl = SCRIPT_BASE + 'cast-config.json';
    var override = params.get('config');
    if (override && sameOrigin(override)) cfgUrl = new URL(override, location.href).href;
    return fetchJson(cfgUrl, 6000)
      .catch(function (e) { log('config not loaded, using built-in defaults:', e && e.message); return {}; })
      .then(function (fileCfg) {
        var cfg = merge(DEFAULTS, fileCfg);
        if (params.get('signal') === 'local') {
          cfg = merge(cfg, { signaling: { host: 'localhost', port: 9000, path: '/', secure: false, key: 'peerjs' }, iceServers: [], turnCredentialsUrl: '' });
        }
        if (isObj(optionConfig)) cfg = merge(cfg, optionConfig);
        return cfg;
      });
  }

  // Static ICE servers, plus short-lived TURN credentials when a URL is configured.
  function resolveIceServers(cfg) {
    var base = Array.isArray(cfg.iceServers) ? cfg.iceServers.slice() : [];
    if (!cfg.turnCredentialsUrl) return Promise.resolve(base);
    return fetchJson(cfg.turnCredentialsUrl, cfg.turnCredentialsTimeoutMs || 4000)
      .then(function (j) {
        var list = j && (j.iceServers || (j.iceServer ? [j.iceServer] : null));
        if (isObj(list)) list = [list];
        if (!Array.isArray(list) || !list.length) throw new Error('no iceServers in response');
        return list.concat(base);
      })
      .catch(function (e) { log('TURN credentials unavailable, STUN only:', e && e.message); return base; });
  }

  function randomCode() {
    var buf = new Uint32Array(1);
    var limit = 4294000000; // multiple of 1e6 → no modulo bias
    var n;
    do { crypto.getRandomValues(buf); n = buf[0]; } while (n >= limit);
    return String(n % 1000000).padStart(6, '0');
  }

  function safeCall(fn) {
    if (typeof fn !== 'function') return;
    var args = Array.prototype.slice.call(arguments, 1);
    try { fn.apply(null, args); } catch (e) { log('page callback threw:', e); }
  }

  /* --------------------------------------------------------------- receiver */

  var active = null; // the one running receiver

  function Receiver(opts) {
    this.opts = opts || {};
    this.room = String(this.opts.room || 'conference').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'conference';
    this.videoEl = this.opts.videoEl;
    this.cfg = null;
    this.peer = null;
    this.code = null;
    this.status = null;
    this.destroyed = false;
    this.session = null;
    this.pending = {};          // connectionId -> data connection from a laptop not sharing yet
    this.healTimer = null;
    this.backoff = 0;
    this.openTimer = null;
    this.rotateTimer = null;
    this.watchdog = null;
    this.generation = 0;
    this._onOnline = this._onOnline.bind(this);
    this._onKey = this._onKey.bind(this);
  }

  Receiver.prototype.start = function () {
    var self = this;
    if (!this.videoEl || typeof this.videoEl.play !== 'function') {
      log('initReceiver: videoEl must be a <video> element');
    }
    if (typeof window.Peer !== 'function') {
      log('peerjs.min.js is not loaded; casting is off');
      this._setStatus('offline');
      return;
    }
    window.addEventListener('online', this._onOnline);
    // Last-resort watchdog: if nothing is healthy and nothing is scheduled, heal.
    this.watchdog = setInterval(function () {
      if (self.destroyed || self.session) return;
      if ((!self.peer || !self.peer.open) && !self.healTimer && !self.openTimer) self._scheduleHeal('watchdog');
    }, 15000);
    this._setStatus('offline');
    loadConfig(this.opts.config).then(function (cfg) {
      if (self.destroyed) return;
      self.cfg = cfg;
      self._newPeer(true);
    });
  };

  Receiver.prototype._setStatus = function (s) {
    if (this.status === s) return;
    this.status = s;
    safeCall(this.opts.onStatus, s);
  };

  Receiver.prototype._onOnline = function () {
    if (this.destroyed || this.session) return;
    if (!this.peer || !this.peer.open) { this.backoff = 0; this._scheduleHeal('online', 300); }
  };

  Receiver.prototype._peerId = function (code) {
    return (this.cfg.signaling.idPrefix || 'jadewh-cast-') + this.room + '-' + code;
  };

  // Create a signaling registration. freshCode: pick a new code first.
  Receiver.prototype._newPeer = function (freshCode) {
    var self = this;
    if (this.destroyed) return;
    // Bump the generation BEFORE dropping the old peer: destroy() emits 'disconnected' /
    // 'close' synchronously, and those must not be mistaken for a failure of the new one.
    var gen = ++this.generation;
    clearTimeout(this.healTimer); this.healTimer = null;
    this._dropPeer();
    if (freshCode || !this.code) this.code = randomCode();
    var code = this.code;
    resolveIceServers(this.cfg).then(function (iceServers) {
      if (self.destroyed || gen !== self.generation) return;
      var sig = self.cfg.signaling;
      var peer;
      try {
        peer = new window.Peer(self._peerId(code), {
          host: sig.host, port: sig.port, path: sig.path, secure: !!sig.secure, key: sig.key || 'peerjs',
          debug: 0,
          config: { iceServers: iceServers, iceTransportPolicy: self.cfg.iceTransportPolicy || 'all' }
        });
      } catch (e) {
        log('could not create peer:', e && e.message);
        self._scheduleHeal('create-failed');
        return;
      }
      self.peer = peer;
      clearTimeout(self.openTimer);
      self.openTimer = setTimeout(function () {
        self.openTimer = null;
        if (gen === self.generation && !peer.open) { log('signaling open timed out'); self._scheduleHeal('open-timeout'); }
      }, 15000);

      peer.on('open', function () {
        if (gen !== self.generation) return;
        clearTimeout(self.openTimer); self.openTimer = null;
        self.backoff = 0;
        log('ready as', peer.id);
        if (!self.session) {
          self._setStatus('ready');
          safeCall(self.opts.onCode, code, self.cfg.displayUrl);
          self._armRotation();
        }
      });
      peer.on('connection', function (conn) { if (gen === self.generation) self._onConnection(conn); });
      peer.on('call', function (call) { if (gen === self.generation) self._onCall(call); });
      peer.on('disconnected', function () {
        if (gen !== self.generation) return;
        log('signaling disconnected');
        if (!self.session) { self._setStatus('offline'); self._scheduleHeal('disconnected'); }
      });
      peer.on('close', function () {
        if (gen !== self.generation) return;
        if (!self.session) { self._setStatus('offline'); self._scheduleHeal('closed'); }
      });
      peer.on('error', function (err) {
        if (gen !== self.generation) return;
        var type = err && err.type;
        log('signaling error:', type, err && err.message);
        if (type === 'unavailable-id') {
          // Someone (or a stale registration of ours) holds this code: take another.
          if (!self.session) self._scheduleHeal('id-taken', 200, true);
        } else if (type === 'peer-unavailable') {
          // Not relevant to a receiver.
        } else if (!peer.open && !self.session) {
          self._setStatus('offline');
          self._scheduleHeal(type || 'error');
        }
      });
    });
  };

  Receiver.prototype._dropPeer = function () {
    clearTimeout(this.openTimer); this.openTimer = null;
    var ids = Object.keys(this.pending);
    for (var i = 0; i < ids.length; i++) { try { this.pending[ids[i]].close(); } catch (e) { /* ignore */ } }
    this.pending = {};
    if (this.peer) {
      var p = this.peer;
      this.peer = null;
      try { p.destroy(); } catch (e) { /* ignore */ }
    }
  };

  // Re-register after a failure, with exponential backoff (1 s … 60 s), forever.
  Receiver.prototype._scheduleHeal = function (why, delayMs, freshCode) {
    var self = this;
    if (this.destroyed || this.session) return;
    if (this.healTimer) { if (freshCode) this._healFresh = true; return; }
    var d = typeof delayMs === 'number' ? delayMs : Math.min(60000, 1000 * Math.pow(2, this.backoff));
    if (typeof delayMs !== 'number') this.backoff = Math.min(this.backoff + 1, 6);
    this._healFresh = !!freshCode;
    log('reconnecting in', Math.round(d / 100) / 10, 's (' + why + ')');
    this.healTimer = setTimeout(function () {
      self.healTimer = null;
      if (self.destroyed || self.session) return;
      self._newPeer(self._healFresh);
    }, d);
  };

  Receiver.prototype._armRotation = function () {
    var self = this;
    clearTimeout(this.rotateTimer);
    var hours = Number(this.cfg.idleCodeHours) || 12;
    this.rotateTimer = setTimeout(function () {
      if (self.destroyed) return;
      if (self.session) { self._armRotation(); return; } // rotates when the share ends anyway
      log('idle code rotation');
      self._newPeer(true);
    }, hours * 3600 * 1000);
  };

  Receiver.prototype._send = function (conn, msg) {
    try { if (conn && conn.open) conn.send(msg); } catch (e) { /* ignore */ }
  };

  Receiver.prototype._roomName = function () {
    var r = this.cfg && this.cfg.rooms;
    return (r && r[this.room]) || this.room;
  };

  // A laptop found this TV (it typed the right code).
  Receiver.prototype._onConnection = function (conn) {
    var self = this;
    var pid = conn.peer;
    var cid = conn.connectionId;
    log('laptop connecting', pid);
    conn.on('open', function () {
      log('laptop connected', pid);
      if (self.session && self.session.conn !== conn) {
        self._send(conn, { type: 'state', state: 'busy', room: self.room, roomName: self._roomName() });
        setTimeout(function () { try { conn.close(); } catch (e) { /* ignore */ } }, 500);
        return;
      }
      // Keep a small number of laptops waiting at once; drop the oldest.
      var ids = Object.keys(self.pending);
      if (ids.length >= 8) { try { self.pending[ids[0]].close(); } catch (e) { /* ignore */ } delete self.pending[ids[0]]; }
      self.pending[cid] = conn;
      conn._jadeSeen = Date.now();
      self._send(conn, { type: 'state', state: 'ready', room: self.room, roomName: self._roomName(), version: VERSION });
    });
    conn.on('data', function (msg) { self._onData(conn, msg); });
    conn.on('close', function () {
      if (self.pending[cid] === conn) delete self.pending[cid];
      if (self.session && self.session.conn === conn) self._end('disconnected');
    });
    conn.on('error', function () { /* close follows */ });
  };

  Receiver.prototype._onData = function (conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    conn._jadeSeen = Date.now();
    var s = this.session;
    var mine = s && s.conn === conn;
    switch (msg.type) {
      case 'ping':
        if (mine) s.lastSeen = Date.now();
        break;
      case 'volume':
        if (mine && this.videoEl) {
          var v = Number(msg.value);
          if (isFinite(v)) {
            v = Math.max(0, Math.min(1, v));
            try { this.videoEl.volume = v; } catch (e) { /* ignore */ }
            s.volume = v;
            this._sendLive();
          }
        }
        break;
      case 'stop':
        if (mine) this._end('sender-stopped');
        else if (this.pending[conn.connectionId] === conn) { delete this.pending[conn.connectionId]; try { conn.close(); } catch (e) { /* ignore */ } }
        break;
      default:
        break;
    }
  };

  // The laptop starts sending its screen.
  Receiver.prototype._onCall = function (call) {
    var self = this;
    // The laptop's open data connection (the most recently heard-from one, if it has several).
    var conn = null, key = null;
    var keys = Object.keys(this.pending);
    for (var k = 0; k < keys.length; k++) {
      var c = this.pending[keys[k]];
      if (c.peer === call.peer && c.open && (!conn || (c._jadeSeen || 0) >= (conn._jadeSeen || 0))) { conn = c; key = keys[k]; }
    }
    if (this.session || !conn) {
      if (conn) this._send(conn, { type: 'state', state: 'busy', room: this.room, roomName: this._roomName() });
      try { call.close(); } catch (e) { /* ignore */ }
      return;
    }
    delete this.pending[key];
    // Everyone else waiting is now looking at a screen in use.
    var others = Object.keys(this.pending);
    for (var i = 0; i < others.length; i++) {
      this._send(this.pending[others[i]], { type: 'state', state: 'busy', room: this.room, roomName: this._roomName() });
    }

    var s = {
      call: call, conn: conn, started: false, ended: false, startedAt: null,
      lastSeen: Date.now(), volume: 1, sound: 'none', dropSince: null, timers: []
    };
    this.session = s;
    clearTimeout(this.healTimer); this.healTimer = null;
    this._setStatus('connecting');
    document.addEventListener('keydown', this._onKey, true);

    var connectMs = Math.max(5, Number(this.cfg.connectTimeoutSeconds) || 12) * 1000 + 8000;
    s.timers.push(setTimeout(function () {
      if (self.session === s && !s.started) { log('share never started'); self._end('error'); }
    }, connectMs));

    var grace = Math.max(3, Number(this.cfg.dropGraceSeconds) || 10) * 1000;
    s.timers.push(setInterval(function () {
      if (self.session !== s) return;
      var now = Date.now();
      if (s.started && now - s.lastSeen > grace) { log('sender silent for', now - s.lastSeen, 'ms'); self._end('disconnected'); return; }
      if (s.dropSince && now - s.dropSince > grace) { log('media path down'); self._end('disconnected'); }
    }, 1000));

    var maxMin = Number(this.cfg.maxSessionMinutes) || 240;
    s.timers.push(setTimeout(function () { if (self.session === s) self._end('timeout'); }, maxMin * 60000));

    call.on('stream', function (stream) { if (self.session === s) self._attach(s, stream); });
    call.on('close', function () { if (self.session === s) self._end(s.started ? 'disconnected' : 'error'); });
    call.on('error', function (e) { log('call error', e && e.type); if (self.session === s) self._end('error'); });

    try {
      call.answer(); // receive only
    } catch (e) {
      log('answer failed', e);
      this._end('error');
      return;
    }
    var pc = call.peerConnection;
    if (pc && pc.addEventListener) {
      var onIce = function () {
        if (self.session !== s) return;
        var st = pc.iceConnectionState;
        if (st === 'disconnected' || st === 'failed') { if (!s.dropSince) s.dropSince = Date.now(); }
        else if (st === 'connected' || st === 'completed') { s.dropSince = null; }
        if (st === 'closed' && s.started) self._end('disconnected');
      };
      pc.addEventListener('iceconnectionstatechange', onIce);
    }
  };

  Receiver.prototype._attach = function (s, stream) {
    var self = this;
    var v = this.videoEl;
    if (!v) { this._end('error'); return; }
    if (v.srcObject !== stream) {
      try { v.srcObject = stream; } catch (e) { log('srcObject failed', e); this._end('error'); return; }
    }
    s.stream = stream;
    var hasAudio = stream.getAudioTracks().length > 0;
    var vt = stream.getVideoTracks()[0];
    if (vt) {
      // If the remote track ends (sender stopped and the call teardown is slow), end promptly.
      vt.addEventListener('ended', function () { if (self.session === s) self._end(s.started ? 'sender-stopped' : 'error'); });
    }
    if (s.playing) { // second 'stream' event (audio track arrived) — just refresh sound state
      s.sound = hasAudio ? (v.muted ? 'off' : 'on') : 'none';
      this._sendLive();
      return;
    }
    s.playing = true;
    v.playsInline = true;
    v.autoplay = true;
    v.muted = false;
    try { v.volume = s.volume; } catch (e) { /* ignore */ }

    var markStarted = function () {
      if (self.session !== s || s.started) return;
      s.started = true;
      s.startedAt = Date.now();
      s.lastSeen = Date.now();
      var tracks = s.stream ? s.stream.getAudioTracks().length : 0;
      s.sound = tracks ? (v.muted ? 'off' : 'on') : 'none';
      log('share live; sound', s.sound);
      safeCall(self.opts.onStart, { startedAt: s.startedAt });
      self._sendLive();
    };

    var p;
    try { p = v.play(); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(markStarted).catch(function (err) {
      if (self.session !== s) return;
      log('autoplay with sound refused, playing muted:', err && err.name);
      v.muted = true;
      var p2;
      try { p2 = v.play(); } catch (e) { p2 = Promise.reject(e); }
      Promise.resolve(p2).then(markStarted).catch(function (e2) {
        log('muted playback refused too:', e2 && e2.name);
        if (self.session === s) self._end('error');
      });
    });
  };

  Receiver.prototype._sendLive = function () {
    var s = this.session;
    if (!s || !s.started) return;
    if (s.stream) {
      var hasAudio = s.stream.getAudioTracks().length > 0;
      s.sound = hasAudio ? (this.videoEl && this.videoEl.muted ? 'off' : 'on') : 'none';
    }
    this._send(s.conn, {
      type: 'state', state: 'live', room: this.room, roomName: this._roomName(),
      sound: s.sound, volume: s.volume, startedAt: s.startedAt,
      maxSessionMinutes: Number(this.cfg.maxSessionMinutes) || 240
    });
  };

  // Staff / anyone in the room: any key or remote button ends the share.
  Receiver.prototype._onKey = function (e) {
    if (!this.session) return;
    try { e.preventDefault(); e.stopPropagation(); } catch (x) { /* ignore */ }
    this._end('staff');
  };

  Receiver.prototype._end = function (reason) {
    var self = this;
    var s = this.session;
    if (!s || s.ended) return;
    s.ended = true;
    log('share ended:', reason);
    for (var i = 0; i < s.timers.length; i++) { clearTimeout(s.timers[i]); clearInterval(s.timers[i]); }
    document.removeEventListener('keydown', this._onKey, true);
    this._send(s.conn, { type: 'state', state: 'ended', reason: reason, room: this.room });
    var v = this.videoEl;
    if (v) {
      try { v.pause(); } catch (e) { /* ignore */ }
      try { v.srcObject = null; } catch (e) { /* ignore */ }
      try { v.removeAttribute('src'); v.muted = false; v.volume = 1; } catch (e) { /* ignore */ }
    }
    this.session = null;
    safeCall(this.opts.onEnd, reason);
    // Let the 'ended' message flush, then tear down and come back with a new code.
    setTimeout(function () {
      try { s.call.close(); } catch (e) { /* ignore */ }
      try { s.conn.close(); } catch (e) { /* ignore */ }
      if (self.destroyed) return;
      // Status stays 'connecting' for the moment it takes to register the new code;
      // 'ready' (with onCode) follows, or 'offline' if signaling is down.
      self.backoff = 0;
      self._newPeer(true);
    }, 250);
  };

  Receiver.prototype.endSession = function (reason) { this._end(reason || 'staff'); };

  Receiver.prototype.destroy = function () {
    if (this.destroyed) return;
    if (this.session) {
      var s = this.session;
      this._send(s.conn, { type: 'state', state: 'ended', reason: 'error', room: this.room });
      for (var i = 0; i < s.timers.length; i++) { clearTimeout(s.timers[i]); clearInterval(s.timers[i]); }
      try { s.call.close(); } catch (e) { /* ignore */ }
      try { s.conn.close(); } catch (e) { /* ignore */ }
      if (this.videoEl) { try { this.videoEl.pause(); this.videoEl.srcObject = null; } catch (e) { /* ignore */ } }
      this.session = null;
    }
    this.destroyed = true;
    this.generation++;
    clearTimeout(this.healTimer); clearTimeout(this.rotateTimer); clearInterval(this.watchdog);
    window.removeEventListener('online', this._onOnline);
    document.removeEventListener('keydown', this._onKey, true);
    this._dropPeer();
  };

  /* ------------------------------------------------------------------- API */

  var api = window.JadeCast || {};
  api.version = VERSION;
  api.initReceiver = function (opts) {
    try {
      if (active) active.destroy();
      active = new Receiver(opts);
      active.start();
      return {
        destroy: function () { api.destroy(); },
        endSession: function (r) { if (active) active.endSession(r); },
        getCode: function () { return active ? active.code : null; }
      };
    } catch (e) {
      log('initReceiver failed:', e);
      safeCall(opts && opts.onStatus, 'offline');
      return { destroy: function () {}, endSession: function () {}, getCode: function () { return null; } };
    }
  };
  api.destroy = function () {
    try { if (active) active.destroy(); } catch (e) { log('destroy failed', e); }
    active = null;
  };
  window.JadeCast = api;
})();
