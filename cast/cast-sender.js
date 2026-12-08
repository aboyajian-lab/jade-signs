/*!
 * Jade screen cast — laptop sender (cast.html).
 * Finds the TV by its 6-digit code, then sends this laptop's screen to it.
 * See cast/README.md. Test-only hook: ?teststream=1 (canvas test pattern instead
 * of the browser's screen picker; used by cast/e2e_test.py).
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
    connectTimeoutSeconds: 12,
    video: { maxWidth: 1920, maxHeight: 1080, frameRate: 24, maxBitrateKbps: 2500 }
  };

  var params = new URLSearchParams(location.search);
  var TEST_STREAM = params.get('teststream') === '1';
  var ROOM_HINT = (params.get('room') || '').toLowerCase().replace(/[^a-z0-9-]/g, '');

  /* ------------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }
  function log() {
    try { var a = Array.prototype.slice.call(arguments); a.unshift('[JadeCast sender]'); console.log.apply(console, a); } catch (e) { /* ignore */ }
  }
  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  function merge(base, over) {
    var out = {}, k;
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
      var t = setTimeout(function () { if (!done) { done = true; try { ctl && ctl.abort(); } catch (e) { /* ignore */ } reject(new Error('timeout')); } }, timeoutMs);
      fetch(url, { cache: 'no-store', credentials: 'omit', signal: ctl ? ctl.signal : undefined })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (j) { if (!done) { done = true; clearTimeout(t); resolve(j); } })
        .catch(function (e) { if (!done) { done = true; clearTimeout(t); reject(e); } });
    });
  }
  function sameOrigin(url) {
    try { return new URL(url, location.href).origin === location.origin; } catch (e) { return false; }
  }
  function loadConfig() {
    var url = 'cast/cast-config.json';
    var o = params.get('config');
    if (o && sameOrigin(o)) url = new URL(o, location.href).href; // never a foreign config
    return fetchJson(url, 6000).catch(function () { return {}; }).then(function (fileCfg) {
      var cfg = merge(DEFAULTS, fileCfg);
      if (params.get('signal') === 'local') {
        cfg = merge(cfg, { signaling: { host: 'localhost', port: 9000, path: '/', secure: false, key: 'peerjs' }, iceServers: [], turnCredentialsUrl: '' });
      }
      return cfg;
    });
  }
  function resolveIceServers(cfg) {
    var base = Array.isArray(cfg.iceServers) ? cfg.iceServers.slice() : [];
    if (!cfg.turnCredentialsUrl) return Promise.resolve(base);
    return fetchJson(cfg.turnCredentialsUrl, cfg.turnCredentialsTimeoutMs || 4000).then(function (j) {
      var list = j && (j.iceServers || (j.iceServer ? [j.iceServer] : null));
      if (isObj(list)) list = [list];
      if (!Array.isArray(list) || !list.length) throw new Error('no iceServers');
      return list.concat(base);
    }).catch(function (e) { log('TURN credentials unavailable, STUN only:', e && e.message); return base; });
  }

  /* ------------------------------------------------------ browser checks */

  var UA = navigator.userAgent || '';
  var uaData = navigator.userAgentData;
  var isMobile = !!(uaData && uaData.mobile) ||
    /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini|IEMobile/i.test(UA) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && !(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia));
  var isEdge = /Edg\//.test(UA);
  var isChromium = !!(uaData && uaData.brands && uaData.brands.some(function (b) { return /Chromium|Google Chrome|Microsoft Edge/.test(b.brand); })) ||
    (/Chrome\//.test(UA) && !/Firefox\//.test(UA));
  var canCapture = TEST_STREAM || !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  var canRtc = typeof window.RTCPeerConnection === 'function';
  var browserTabWord = isEdge ? 'Edge tab' : 'Chrome tab';

  /* --------------------------------------------------------------- state */

  var cfg = null;
  var cfgReady = loadConfig().then(function (c) { cfg = c; return c; });
  var peer = null, peerPromise = null;
  var unavailableWaiters = {};   // target id -> callback(), for 'peer-unavailable'
  var probeSeq = 0;
  var probe = null;              // { code, promise, result, conns }
  var session = null;            // active share
  var lastVolumeSent = 0, volumeTimer = null;

  var el = {
    entry: $('view-entry'), live: $('view-live'), unsupported: $('view-unsupported'),
    form: $('cast-form'), code: $('code'), codeWrap: $('code-wrap'),
    boxes: Array.prototype.slice.call(document.querySelectorAll('.code-boxes .box')),
    status: $('code-status'), alert: $('alert'), alertTitle: $('alert-title'), alertText: $('alert-text'),
    share: $('share-btn'), shareLabel: document.querySelector('#share-btn .btn-label'), entryTip: $('entry-tip'),
    liveRoom: $('live-room'), liveTitle: $('live-title'), liveState: $('live-state'), liveStateText: $('live-state-text'),
    stop: $('stop-btn'), volume: $('volume'), volumeOut: $('volume-out'), soundNote: $('sound-note'), liveTip: $('live-tip')
  };

  var MSG = {
    missing: ["That code isn't on a screen right now.", 'Check the TV — the code changes after each use.'],
    busy: ['This screen is in use.', 'Someone is sharing to this TV right now. When they stop, the TV will show a new code.'],
    denied: ["Screen sharing didn't start.", 'The picker was closed or your browser blocked it. Press Share my screen and choose a tab, window or screen. On a Mac, your browser may also need Screen Recording permission in System Settings, under Privacy & Security.'],
    relay: ["Your screen couldn't reach the TV.", "This room's network is blocking the connection. Please tell the leasing office: the screen share relay needs to be turned on."],
    offline: ["The screen share service can't be reached right now.", 'Check that this laptop is online, then try again in a minute.'],
    incomplete: ['Enter the 6-digit code from the TV.', 'You will find it along the bottom of the TV screen.'],
    lost: ['The connection to the TV was lost.', 'Enter the new code on the TV to share again.'],
    'ended-staff': ['The share was ended from the room.', 'Someone pressed a button on the TV remote. To share again, enter the new code on the TV.'],
    'ended-timeout': ['Your share reached its time limit.', 'Shares end after {h}. Enter the new code on the TV to keep going.'],
    'ended-error': ["The TV couldn't show your screen.", 'Enter the new code on the TV and try again.'],
    stopped: ['Your screen is off the TV.', 'Thanks. To share again, enter the new code shown on the TV.'],
    failed: ["Something went wrong on this page.", 'Reload the page and try again.']
  };

  /* -------------------------------------------------------------- views */

  function show(view) {
    el.entry.hidden = view !== 'entry';
    el.live.hidden = view !== 'live';
    el.unsupported.hidden = view !== 'unsupported';
    document.body.setAttribute('data-view', view);
  }

  function setAlert(key, kind, fill) {
    if (!key) { el.alert.hidden = true; el.alert.removeAttribute('data-key'); return; }
    var m = MSG[key] || MSG.failed;
    var text = m[1];
    if (fill) for (var k in fill) text = text.replace('{' + k + '}', fill[k]);
    el.alertTitle.textContent = m[0];
    el.alertText.textContent = text;
    el.alert.className = 'alert' + (kind === 'info' ? ' info' : '');
    el.alert.setAttribute('role', kind === 'info' ? 'status' : 'alert');
    el.alert.setAttribute('data-key', key);
    el.alert.hidden = false;
  }

  function setStatus(text, cls) {
    el.status.textContent = text || '';
    el.status.className = 'status' + (cls ? ' ' + cls : '');
  }

  function setBusy(on, label) {
    el.share.setAttribute('aria-busy', on ? 'true' : 'false');
    el.shareLabel.textContent = label || 'Share my screen';
  }

  function roomName(room) { return (cfg && cfg.rooms && cfg.rooms[room]) || 'the TV'; }

  /* ---------------------------------------------------------- code field */

  function digits() { return (el.code.value || '').replace(/\D/g, '').slice(0, 6); }

  function renderBoxes() {
    var d = digits();
    var focused = document.activeElement === el.code;
    el.codeWrap.classList.toggle('focused', focused);
    for (var i = 0; i < el.boxes.length; i++) {
      el.boxes[i].textContent = d.charAt(i) || '';
      el.boxes[i].classList.toggle('filled', i < d.length);
      el.boxes[i].classList.toggle('current', i === Math.min(d.length, 5) && (d.length < 6 || i === 5));
    }
  }

  function onCodeInput() {
    var d = digits();
    if (el.code.value !== d) el.code.value = d;
    el.codeWrap.classList.remove('invalid', 'found');
    renderBoxes();
    if (el.alert.getAttribute('data-key') && el.alert.getAttribute('data-key') !== 'offline') setAlert(null);
    if (d.length === 6) startProbe(d);
    else { cancelProbe(); setStatus(''); }
  }

  /* ------------------------------------------------------------ signaling */

  function ensurePeer() {
    if (peer && peer.open) return Promise.resolve(peer);
    if (peerPromise) return peerPromise;
    peerPromise = cfgReady.then(resolveIceServers).then(function (iceServers) {
      return new Promise(function (resolve, reject) {
        if (peer) { try { peer.destroy(); } catch (e) { /* ignore */ } peer = null; }
        if (typeof window.Peer !== 'function') { reject(new Error('offline')); return; }
        var sig = cfg.signaling;
        var p;
        try {
          p = new window.Peer({
            host: sig.host, port: sig.port, path: sig.path, secure: !!sig.secure, key: sig.key || 'peerjs', debug: 0,
            config: { iceServers: iceServers, iceTransportPolicy: cfg.iceTransportPolicy || 'all' }
          });
        } catch (e) { reject(new Error('offline')); return; }
        peer = p;
        var settled = false;
        var t = setTimeout(function () { if (!settled) { settled = true; reject(new Error('offline')); try { p.destroy(); } catch (e) { /* ignore */ } } }, 10000);
        p.on('open', function () { if (!settled) { settled = true; clearTimeout(t); resolve(p); } });
        p.on('error', function (err) {
          var type = err && err.type;
          if (type === 'peer-unavailable') {
            var m = String(err.message || '').match(/peer\s+(\S+)$/);
            var id = m && m[1];
            if (id && unavailableWaiters[id]) unavailableWaiters[id]();
            return;
          }
          log('signaling error', type, err && err.message);
          if (!settled) { settled = true; clearTimeout(t); reject(new Error('offline')); }
        });
        p.on('disconnected', function () { log('signaling disconnected'); });
      });
    }).then(function (p) { peerPromise = null; return p; }, function (e) { peerPromise = null; throw e; });
    return peerPromise;
  }

  function targetId(room, code) { return (cfg.signaling.idPrefix || 'jadewh-cast-') + room + '-' + code; }

  // Look for a TV showing this code in each room. Resolves with
  // { status: 'ready'|'busy'|'missing'|'relay'|'offline', conn, room, id }.
  function findTv(code, seq) {
    return cfgReady.then(ensurePeer).then(function (p) {
      var rooms = ROOM_HINT ? [ROOM_HINT] : Object.keys(cfg.rooms || {});
      if (!rooms.length) rooms = ['conference', 'coworking', 'leasing'];
      var timeoutMs = Math.max(5, Number(cfg.connectTimeoutSeconds) || 12) * 1000;
      var conns = [];
      if (probe && probe.seq === seq) probe.conns = conns;

      return new Promise(function (resolve) {
        var left = rooms.length, sawSilent = false, done = false;
        function finish(res) {
          if (done) return;
          done = true;
          for (var i = 0; i < conns.length; i++) if (conns[i] !== res.conn) { try { conns[i].close(); } catch (e) { /* ignore */ } }
          resolve(res);
        }
        function oneDone(kind) {
          if (kind === 'silent') sawSilent = true;
          if (--left === 0) finish({ status: sawSilent ? 'relay' : 'missing' });
        }
        rooms.forEach(function (room) {
          var id = targetId(room, code);
          var settled = false;
          var live = 0;        // attempts not yet closed
          var timers = [];
          var mine = [];
          function settle(kind, res) {
            if (settled) return;
            settled = true;
            timers.forEach(clearTimeout);
            delete unavailableWaiters[id];
            mine.forEach(function (c) { if (!res || c !== res.conn) { try { c.close(); } catch (e) { /* ignore */ } } });
            if (res) finish(res); else oneDone(kind);
          }
          // One data connection attempt. A second one is started half-way through the
          // timeout if the first hasn't answered: a WebRTC handshake occasionally stalls,
          // and a fresh attempt usually completes at once.
          function attempt() {
            if (settled) return;
            var conn;
            try { conn = p.connect(id, { serialization: 'json', reliable: true, metadata: { v: VERSION } }); }
            catch (e) { conn = null; }
            if (!conn) { if (!live) settle('missing'); return; }
            live++;
            conns.push(conn);
            mine.push(conn);
            conn.on('data', function first(msg) {
              if (settled || !msg || msg.type !== 'state') return;
              conn.off('data', first);
              if (msg.state === 'ready' || msg.state === 'busy') settle(null, { status: msg.state, conn: conn, room: msg.room || room, roomName: msg.roomName, id: id });
              else settle('missing');
            });
            conn.on('close', function () {
              live--;
              // The TV exists (no 'unavailable' from the server) but the link failed: a
              // network path problem, i.e. the relay case — unless another attempt is open.
              if (!settled && live <= 0 && retried) settle('silent');
            });
            conn.on('error', function () { /* close or timeout follows */ });
          }
          var retried = false;
          unavailableWaiters[id] = function () { settle('missing'); };
          attempt();
          timers.push(setTimeout(function () { retried = true; if (!settled) { log('no answer yet, retrying', room); attempt(); } }, Math.round(timeoutMs * 0.55)));
          timers.push(setTimeout(function () { settle('silent'); }, timeoutMs));
        });
      });
    }).catch(function () { return { status: 'offline' }; });
  }

  function cancelProbe() {
    if (!probe) return;
    var p = probe;
    probe = null;
    if (p.conns) for (var i = 0; i < p.conns.length; i++) { try { p.conns[i].close(); } catch (e) { /* ignore */ } }
    if (p.result && p.result.conn) { try { p.result.conn.close(); } catch (e) { /* ignore */ } }
  }

  function startProbe(code) {
    if (probe && probe.code === code && (!probe.result || (probe.result.status === 'ready' && probe.result.conn && probe.result.conn.open))) return probe.promise;
    cancelProbe();
    var seq = ++probeSeq;
    var pr = { code: code, seq: seq, result: null, conns: [] };
    probe = pr;
    setStatus('Looking for that screen', 'busy');
    pr.promise = findTv(code, seq).then(function (res) {
      log('probe result', res.status, res.room || '');
      if (probe !== pr) { if (res.conn) { try { res.conn.close(); } catch (e) { /* ignore */ } } return res; }
      pr.result = res;
      if (res.conn) watchTarget(pr, res);
      if (session) return res; // the share flow reports it
      reportProbe(res);
      return res;
    });
    return pr.promise;
  }

  function reportProbe(res) {
    if (res.status === 'ready') {
      el.codeWrap.classList.add('found');
      setStatus('Found the ' + (res.roomName || roomName(res.room)) + ' screen.', 'ok');
      setAlert(null);
    } else {
      setStatus('');
      el.codeWrap.classList.add('invalid');
      setAlert(res.status);
    }
  }

  // Messages from the TV while we're waiting to share (before a call exists).
  function watchTarget(pr, res) {
    res.conn.on('data', function (msg) {
      if (!msg || msg.type !== 'state') return;
      if (session && session.conn === res.conn) { onTvState(msg); return; }
      if (probe !== pr) return;
      if (msg.state === 'busy') { pr.result = { status: 'busy' }; reportProbe(pr.result); }
    });
    res.conn.on('close', function () {
      if (session && session.conn === res.conn) { lost(); return; }
      if (probe === pr && pr.result === res) pr.result = null; // will re-probe on Share
    });
  }

  /* ---------------------------------------------------------- capture */

  function captureScreen() {
    if (TEST_STREAM) return Promise.resolve(testPattern());
    var v = (cfg && cfg.video) || DEFAULTS.video;
    var opts = {
      video: { width: { max: v.maxWidth }, height: { max: v.maxHeight }, frameRate: { ideal: v.frameRate, max: v.frameRate } },
      audio: isChromium
    };
    if (isChromium) {
      opts.selfBrowserSurface = 'exclude';
      opts.surfaceSwitching = 'include';
      opts.systemAudio = 'include';
    }
    var md = navigator.mediaDevices;
    return md.getDisplayMedia(opts).catch(function (e) {
      if (e && e.name === 'TypeError') return md.getDisplayMedia({ video: true }); // older browsers
      throw e;
    });
  }

  // TEST ONLY (?teststream=1): a moving pattern plus a tone, so the media path can be
  // exercised where no real screen picker exists (headless CI).
  function testPattern() {
    var c = document.createElement('canvas');
    c.width = 1280; c.height = 720;
    var g = c.getContext('2d');
    var t0 = performance.now();
    (function draw() {
      var t = (performance.now() - t0) / 1000;
      g.fillStyle = '#002c3f'; g.fillRect(0, 0, c.width, c.height);
      for (var i = 0; i < 8; i++) {
        g.fillStyle = ['#edeae8', '#bcd3e2', '#f4b97d', '#75937b', '#1b6083', '#004c74', '#9599a5', '#5d6270'][i];
        g.fillRect(i * 160, 520, 160, 200);
      }
      g.fillStyle = '#f4b97d';
      g.fillRect(((t * 300) % (c.width + 200)) - 200, 300, 200, 160);
      g.fillStyle = '#edeae8';
      g.font = '500 72px Cormorant, serif';
      g.fillText('Test pattern', 60, 140);
      g.font = '500 48px Roboto, sans-serif';
      g.fillText(t.toFixed(1) + ' s', 60, 220);
      if (!c._stopped) setTimeout(draw, 1000 / 24);
    })();
    var stream = c.captureStream(24);
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      var ac = new AC();
      var osc = ac.createOscillator();
      var gain = ac.createGain(); gain.gain.value = 0.05;
      var dst = ac.createMediaStreamDestination();
      osc.frequency.value = 440; osc.connect(gain); gain.connect(dst); osc.start();
      dst.stream.getAudioTracks().forEach(function (tr) { stream.addTrack(tr); });
      stream._ac = ac;
    } catch (e) { log('test audio unavailable', e); }
    stream.getVideoTracks()[0].addEventListener('ended', function () { c._stopped = true; });
    stream._canvas = c;
    return stream;
  }

  function stopTracks(stream) {
    if (!stream) return;
    stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
    if (stream._canvas) stream._canvas._stopped = true;
    if (stream._ac) { try { stream._ac.close(); } catch (e) { /* ignore */ } }
  }

  /* -------------------------------------------------------------- share */

  function onShare(ev) {
    if (ev) ev.preventDefault();
    if (session || el.share.getAttribute('aria-busy') === 'true') return;
    var code = digits();
    if (code.length !== 6) {
      el.codeWrap.classList.add('invalid');
      setAlert('incomplete');
      el.code.focus();
      return;
    }
    if (probe && probe.code === code && probe.result && probe.result.status !== 'ready' && probe.result.status !== 'busy') {
      // Known-bad code: re-check rather than open the picker for nothing.
      cancelProbe();
    }
    setAlert(null);
    setBusy(true, 'Choose what to share');
    // The picker must open straight from the click (browsers require it).
    var streamP;
    try { streamP = captureScreen(); } catch (e) { streamP = Promise.reject(e); }
    var tvP = startProbe(code);

    streamP.then(function (stream) {
      setBusy(true, 'Connecting');
      return tvP.then(function (res) {
        if (res.status === 'ready' && res.conn && !res.conn.open) res = { status: 'relay' };
        if (!res || res.status !== 'ready') {
          stopTracks(stream);
          setBusy(false);
          reportProbe(res || { status: 'missing' });
          return;
        }
        startCall(stream, res);
      });
    }).catch(function (err) {
      log('capture failed', err && err.name, err && err.message);
      setBusy(false);
      if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError' || err.name === 'SecurityError' || err.name === 'NotFoundError' || err.name === 'InvalidStateError')) setAlert('denied');
      else setAlert('failed');
    });
  }

  function startCall(stream, target) {
    var vt = stream.getVideoTracks()[0];
    if (vt) { try { vt.contentHint = 'detail'; } catch (e) { /* ignore */ } }
    var call;
    try { call = peer.call(target.id, stream, { metadata: { v: VERSION } }); } catch (e) { call = null; }
    if (!call) { stopTracks(stream); setBusy(false); setAlert('offline'); return; }

    var s = session = {
      call: call, conn: target.conn, stream: stream, room: target.room, roomName: target.roomName,
      live: false, ending: false, timers: [], startedAt: null, sound: 'none'
    };
    probe = null; // the session owns the connection now

    showLive(s);

    if (TEST_STREAM) { // TEST ONLY: lets cast/e2e_test.py simulate the native Stop bar and a frozen laptop
      window.__castSenderTest = {
        stream: stream,
        nativeStop: function () { var t = stream.getVideoTracks()[0]; if (t) t.dispatchEvent(new Event('ended')); },
        freeze: function () { s.timers.forEach(function (t) { clearInterval(t); }); },
        senderParams: function () {
          var snd = call.peerConnection.getSenders().filter(function (x) { return x.track && x.track.kind === 'video'; })[0];
          var e = snd ? snd.getParameters().encodings[0] : {};
          return { maxBitrate: e.maxBitrate, maxFramerate: e.maxFramerate, contentHint: snd ? snd.track.contentHint : null };
        }
      };
    }

    s.timers.push(setInterval(function () { sendTv({ type: 'ping', t: Date.now() }); }, 2000));
    s.timers.push(setInterval(function () { renderElapsed(s); }, 15000));
    var timeoutMs = Math.max(5, Number(cfg.connectTimeoutSeconds) || 12) * 1000;
    s.timers.push(setTimeout(function () {
      if (session === s && !s.live) { log('no picture on the TV after', timeoutMs, 'ms'); finish('relay'); }
    }, timeoutMs));

    if (vt) vt.addEventListener('ended', function () { if (session === s) { sendTv({ type: 'stop' }); finish('stopped'); } });
    call.on('close', function () { if (session === s && !s.ending) lost(); });
    call.on('error', function () { if (session === s && !s.ending) lost(); });

    var pc = call.peerConnection;
    if (pc && pc.addEventListener) {
      var tuned = false;
      pc.addEventListener('iceconnectionstatechange', function () {
        var st = pc.iceConnectionState;
        if ((st === 'connected' || st === 'completed') && !tuned) { tuned = true; tune(pc); }
        if (st === 'failed' && session === s) { s.live ? lost() : finish('relay'); }
      });
    }
  }

  // Quality for a 1080p TV over a relay: ≤ maxBitrate, ≤ frameRate, keep text sharp.
  function tune(pc) {
    try {
      var v = cfg.video || DEFAULTS.video;
      pc.getSenders().forEach(function (snd) {
        if (!snd.track || snd.track.kind !== 'video' || !snd.getParameters) return;
        var p = snd.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        p.encodings[0].maxBitrate = (Number(v.maxBitrateKbps) || 2500) * 1000;
        p.encodings[0].maxFramerate = Number(v.frameRate) || 24;
        try { p.degradationPreference = 'maintain-resolution'; } catch (e) { /* ignore */ }
        snd.setParameters(p).then(function () { log('sender tuned', JSON.stringify({ maxBitrate: p.encodings[0].maxBitrate, maxFramerate: p.encodings[0].maxFramerate })); }).catch(function (e) {
          // Some browsers reject degradationPreference; retry without it.
          try { delete p.degradationPreference; snd.setParameters(p).catch(function () {}); } catch (x) { /* ignore */ }
          log('setParameters', e && e.message);
        });
      });
    } catch (e) { log('tune failed', e); }
  }

  function sendTv(msg) {
    try { if (session && session.conn && session.conn.open) session.conn.send(msg); } catch (e) { /* ignore */ }
  }

  function onTvState(msg) {
    var s = session;
    if (!s) return;
    if (msg.state === 'live') {
      if (!s.live) { s.live = true; s.startedAt = msg.startedAt || Date.now(); }
      s.sound = msg.sound;
      s.maxMin = msg.maxSessionMinutes;
      renderLive(s);
    } else if (msg.state === 'busy') {
      finish('busy');
    } else if (msg.state === 'ended') {
      var r = msg.reason;
      if (r === 'sender-stopped') finish('stopped');
      else if (r === 'staff') finish('ended-staff');
      else if (r === 'timeout') finish('ended-timeout');
      else if (r === 'disconnected') finish('lost');
      else finish(s.live ? 'ended-error' : 'relay');
    }
  }

  function lost() { if (session) finish(session.live ? 'lost' : 'relay'); }

  // End the local share and go back to code entry with a message.
  function finish(key) {
    var s = session;
    if (!s || s.ending) return;
    s.ending = true;
    session = null;
    s.timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
    stopTracks(s.stream);
    setTimeout(function () {
      try { s.call.close(); } catch (e) { /* ignore */ }
      try { s.conn.close(); } catch (e) { /* ignore */ }
    }, 150);
    el.code.value = '';
    el.codeWrap.classList.remove('found', 'invalid');
    renderBoxes();
    setStatus('');
    setBusy(false);
    show('entry');
    var hours = Math.round(((s.maxMin || (cfg && cfg.maxSessionMinutes) || 240) / 60) * 10) / 10;
    setAlert(key, key === 'stopped' ? 'info' : 'error', { h: hours === 1 ? '1 hour' : hours + ' hours' });
    try { el.code.focus(); } catch (e) { /* ignore */ }
  }

  function onStop() {
    if (!session) return;
    sendTv({ type: 'stop' });
    finish('stopped');
  }

  /* ------------------------------------------------------------ live UI */

  function showLive(s) {
    show('live');
    el.liveRoom.textContent = s.roomName || roomName(s.room);
    el.liveTitle.innerHTML = 'Connecting <em>to the TV</em>';
    el.liveState.classList.remove('on');
    el.liveStateText.textContent = 'Connecting to the TV…';
    el.volume.value = 100; el.volumeOut.textContent = '100%';
    el.soundNote.textContent = '';
    renderTip(s);
    try { el.liveTitle.focus(); } catch (e) { /* ignore */ }
  }

  function renderLive(s) {
    el.liveTitle.innerHTML = 'You’re <em>on the TV</em>';
    el.liveState.classList.add('on');
    renderElapsed(s);
    if (s.sound === 'off') el.soundNote.textContent = 'Sound is off on the TV. Your picture is showing; the TV did not allow sound to play. Staff can turn on sound for this screen.';
    else el.soundNote.textContent = '';
    renderTip(s);
  }

  function renderElapsed(s) {
    if (!s.live || session !== s) return;
    var min = Math.floor((Date.now() - s.startedAt) / 60000);
    el.liveStateText.innerHTML = '';
    el.liveStateText.appendChild(document.createTextNode('On the TV now'));
    if (min >= 1) {
      var span = document.createElement('span');
      span.className = 'numeric';
      span.textContent = ' · ' + (min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min');
      el.liveStateText.appendChild(span);
    }
  }

  function renderTip(s) {
    var hasAudio = s.stream && s.stream.getAudioTracks().length > 0;
    if (hasAudio && s.sound === 'off') el.liveTip.textContent = '';
    else if (hasAudio) el.liveTip.textContent = 'Sound from what you shared plays on the TV.';
    else if (isChromium) el.liveTip.textContent = 'No sound is being sent. To send sound, stop and share a ' + browserTabWord + ' with “Also share tab audio” turned on.';
    else el.liveTip.textContent = 'This browser sends picture only. For sound, use Chrome or Edge and share a tab.';
  }

  function onVolume() {
    var v = Number(el.volume.value) || 0;
    el.volumeOut.textContent = v + '%';
    var now = Date.now();
    clearTimeout(volumeTimer);
    var send = function () { lastVolumeSent = Date.now(); sendTv({ type: 'volume', value: v / 100 }); };
    if (now - lastVolumeSent > 120) send(); else volumeTimer = setTimeout(send, 120);
  }

  /* --------------------------------------------------------------- boot */

  function boot() {
    var urlTarget = document.getElementById('unsupported-url');
    cfgReady.then(function (c) { if (urlTarget) urlTarget.textContent = c.displayUrl || 'jadewh.com/cast'; });

    if (isMobile && !TEST_STREAM) { show('unsupported'); return; }
    if (!canCapture || !canRtc) {
      $('unsupported-title').innerHTML = 'This browser can’t <em>share its screen</em>';
      $('unsupported-text').textContent = 'Open this page in the latest Chrome, Edge, Safari or Firefox on your laptop.';
      show('unsupported');
      return;
    }
    show('entry');
    el.entryTip.textContent = isChromium
      ? 'For sound, choose a ' + browserTabWord + ' in the picker and turn on “Also share tab audio”.'
      : 'This browser shares picture only. For sound, use Chrome or Edge.';

    el.code.addEventListener('input', onCodeInput);
    el.code.addEventListener('focus', renderBoxes);
    el.code.addEventListener('blur', renderBoxes);
    el.code.addEventListener('keyup', renderBoxes);
    el.code.addEventListener('paste', function () { setTimeout(onCodeInput, 0); });
    el.form.addEventListener('submit', onShare);
    el.stop.addEventListener('click', onStop);
    el.volume.addEventListener('input', onVolume);

    // Closing the tab or navigating away ends the share on the TV right away.
    window.addEventListener('pagehide', function () {
      if (session) { sendTv({ type: 'stop' }); try { session.call.close(); } catch (e) { /* ignore */ } }
    });

    var pre = (params.get('code') || '').replace(/\D/g, '').slice(0, 6);
    if (pre) { el.code.value = pre; onCodeInput(); }
    renderBoxes();
    if (!pre) { try { el.code.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }

    // Warm up the signaling connection so the code check is instant.
    cfgReady.then(ensurePeer).catch(function () {
      if (!session) setAlert('offline');
    });
  }

  window.JadeCastSender = { version: VERSION };
  try { boot(); } catch (e) { log('boot failed', e); try { setAlert('failed'); } catch (x) { /* ignore */ } }
})();
