/* Open House Passport — ของกลางทุกหน้า
 * รหัสผู้ร่วมงาน (สูตรตัวตรวจต้องตรงกับ gas/Code.gs idCheck_) · เรียก API · วาด QR · เก็บข้อมูลในเครื่อง · ข้อความแจ้ง */
(function () {
  'use strict';
  var CONF = window.OH_CONFIG || {};
  var ALPHA = '23456789ACDFGHJKMNPQRTVWXY';
  var WEIGHT = [1, 3, 5, 7, 9, 11, 15, 17];
  var OH = window.OH = {};

  OH.ALPHA = ALPHA;
  OH.base = location.origin + location.pathname.replace(/[^/]*$/, '');
  OH.apiUrl = String(CONF.api || '').trim();

  /* หน้าเว็บขึ้น GitHub แล้วแต่ยังไม่ได้ใส่ลิงก์ API ใน config.js → ขึ้น "ยังไม่เปิดใช้งาน" แทนข้อความเน็ตหลุด */
  OH.notReady = function () {
    if (OH.apiUrl || window.OH_MOCK) return false;
    var main = document.querySelector('main') || document.body;
    main.innerHTML = '<section class="card center" style="margin-top:24px"><div style="font-size:48px">🛠️</div>' +
      '<h2>ระบบยังไม่เปิดใช้งาน</h2><p class="muted">กำลังเตรียมระบบสำหรับงาน Open House</p>' +
      '<p class="muted sm">ผู้ดูแล: ยังไม่ได้ใส่ลิงก์ API ในไฟล์ config.js</p></section>';
    return true;
  };

  /* ---------- รหัสผู้ร่วมงาน: สุ่ม 8 ตัว + ตัวตรวจ 1 ตัว ---------- */
  OH.check = function (s8) {
    var sum = 0;
    for (var i = 0; i < 8; i++) sum += ALPHA.indexOf(s8.charAt(i)) * WEIGHT[i];
    return ALPHA.charAt(sum % 26);
  };
  OH.rand = function (n) {
    var out = '', buf = new Uint8Array(32), c = window.crypto;
    while (out.length < n) {
      if (c && c.getRandomValues) c.getRandomValues(buf);
      else for (var j = 0; j < buf.length; j++) buf[j] = Math.floor(Math.random() * 256);
      for (var i = 0; i < buf.length && out.length < n; i++) if (buf[i] < 234) out += ALPHA.charAt(buf[i] % 26);
    }
    return out;
  };
  OH.newId = function () { var s = OH.rand(8); return s + OH.check(s); };
  OH.newTok = function () { return OH.rand(20); };
  /** รหัสที่พิมพ์/สแกนมา → รหัสมาตรฐาน 9 ตัว (ผิดรูปแบบหรือตัวตรวจไม่ตรง = '') */
  OH.norm = function (raw) {
    var s = String(raw || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/S/g, '5').replace(/Z/g, '2').replace(/B/g, '8');
    if (s.length !== 9) return '';
    for (var i = 0; i < 9; i++) if (ALPHA.indexOf(s.charAt(i)) < 0) return '';
    return OH.check(s.slice(0, 8)) === s.charAt(8) ? s : '';
  };
  OH.fmt = function (id) { id = String(id || ''); return id.slice(0, 3) + '-' + id.slice(3, 6) + '-' + id.slice(6); };
  /** ข้อความใน QR (ลิงก์พาสปอร์ต .../#รหัส หรือรหัสล้วน) → รหัส */
  OH.idFromText = function (txt) {
    txt = String(txt || '').trim();
    var h = txt.lastIndexOf('#');
    if (h >= 0) txt = txt.slice(h + 1);
    else if (/^https?:/i.test(txt)) return '';
    try { txt = decodeURIComponent(txt); } catch (e) { /* ใช้ตามเดิม */ }
    return OH.norm(txt.replace(/^(id|p)=/i, ''));
  };
  OH.passUrl = function (id) { return OH.base + '#' + id; };

  /* ---------- เก็บข้อมูลในเครื่อง ---------- */
  OH.load = function (k, d) {
    try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; }
  };
  OH.save = function (k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  };

  /* ---------- เรียก API (fetch POST ข้อความ JSON = ไม่มี preflight) ----------
   * ระบบตอบ busy / ตอบไม่ใช่ JSON (Apps Script งานล้น) = รอสุ่มแล้วส่งใหม่เอง · เน็ตหลุด = reject ให้หน้าเว็บจัดการ */
  OH.api = function (body, opt) {
    opt = opt || {};
    var tries = opt.tries == null ? 3 : opt.tries, n = 0;
    function once() {
      if (window.OH_MOCK) return window.OH_MOCK(body);
      if (!OH.apiUrl) return Promise.reject(new Error('ยังไม่ได้ใส่ลิงก์ API ในไฟล์ config.js'));
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, opt.timeout || 30000);
      return fetch(OH.apiUrl, {
        method: 'POST', body: JSON.stringify(body), credentials: 'omit', redirect: 'follow',
        signal: ctl ? ctl.signal : undefined
      }).then(function (r) { return r.text(); }).then(function (t) {
        clearTimeout(timer);
        try { return JSON.parse(t); } catch (e) { return { ok: false, err: 'busy', msg: 'ระบบตอบกลับผิดปกติ' }; }
      }, function (e) { clearTimeout(timer); throw e; });
    }
    function go() {
      n++;
      return once().then(function (res) {
        if (!res || typeof res !== 'object') res = { ok: false, err: 'busy' };
        if (res.err === 'busy' && n < tries) return OH.wait(400 + Math.random() * 900 * n).then(go);
        return res;
      });
    }
    return go();
  };

  /* ---------- QR (SVG คมทุกขนาด) ---------- */
  if (window.qrcode && qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  }
  OH.qrSvg = function (text, ecc) {
    var q = qrcode(0, ecc || 'M');
    q.addData(String(text));
    q.make();
    var n = q.getModuleCount(), m = 4, s = n + m * 2, d = [];
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (!q.isDark(r, c)) continue;
        var run = 1;
        while (c + run < n && q.isDark(r, c + run)) run++;
        d.push('M' + (c + m) + ' ' + (r + m) + 'h' + run + 'v1h-' + run + 'z');
        c += run - 1;
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + s + ' ' + s + '" shape-rendering="crispEdges">' +
      '<rect width="' + s + '" height="' + s + '" fill="#fff"/><path fill="#000" d="' + d.join('') + '"/></svg>';
  };

  /* ---------- หน้าจอ ---------- */
  OH.$ = function (id) { return document.getElementById(id); };
  OH.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  };
  OH.wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  OH.hm = function (t) { var d = t ? new Date(t) : new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };

  var toastTimer = null;
  OH.toast = function (msg, kind, ms) {
    var el = OH.$('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    el.hidden = false;
    void el.offsetWidth;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('on');
      setTimeout(function () { if (!el.classList.contains('on')) el.hidden = true; }, 300);
    }, ms || 3000);
  };

  OH.copy = function (text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy') ? res() : rej(new Error('copy')); } catch (e) { rej(e); }
      document.body.removeChild(t);
    });
  };

  /** แคชหน้าเว็บไว้ในเครื่อง (เน็ตหลุดยังเปิดพาสปอร์ตได้) — ไม่ใช้ตอนทดสอบในเครื่อง */
  OH.sw = function () {
    if (window.OH_MOCK || !('serviceWorker' in navigator) || location.protocol !== 'https:') return;
    navigator.serviceWorker.register('sw.js').catch(function () { /* ไม่มีก็ใช้ได้ */ });
  };

  /** เสียง/สั่นตอบรับ (เครื่องประจำฐาน) — ต้องเรียก OH.sound.unlock() จากการกดปุ่มครั้งแรก */
  OH.sound = (function () {
    var ctx = null;
    function unlock() {
      try {
        if (!ctx) { var A = window.AudioContext || window.webkitAudioContext; if (A) ctx = new A(); }
        if (ctx && ctx.state === 'suspended') ctx.resume();
      } catch (e) { ctx = null; }
    }
    function tone(freq, dur, at, type, vol) {
      if (!ctx) return;
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + (at || 0);
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.25, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + dur + 0.02);
    }
    function vib(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* ignore */ } }
    return {
      unlock: unlock,
      ok: function () { tone(1320, 0.12); vib(60); },
      dup: function () { tone(880, 0.09, 0, 'triangle'); tone(880, 0.09, 0.14, 'triangle'); vib([40, 60, 40]); },
      bad: function () { tone(220, 0.35, 0, 'square', 0.18); vib([120, 60, 120]); }
    };
  })();
})();
