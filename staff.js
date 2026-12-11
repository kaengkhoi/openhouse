/* เครื่องประจำฐาน — สแกน QR ผู้ร่วมงาน = บันทึกผ่านฐานทันที (กดยกเลิกได้ภายใน 5 วินาที)
 * - ตั้งเครื่องด้วย "QR ตั้งเครื่อง" (staff.html#s=รหัสฐาน&k=รหัสลับ) จากหลังบ้าน — รหัสลับถูกลบออกจากแถบที่อยู่ทันที
 * - สแกนแล้วเก็บลงคิวในเครื่องก่อน แล้วทยอยส่งครั้งละไม่เกิน 20 รายการ (เน็ตหลุด/ระบบยุ่ง ไม่หาย ส่งเองภายหลัง)
 * - คิวและประวัติอยู่ใน localStorage: ปิดเปิดหน้าใหม่ได้ ข้อมูลไม่หาย */
(function () {
  'use strict';
  var $ = OH.$, esc = OH.esc;
  var K_ST = 'oh.staff', K_Q = 'oh.q', K_H = 'oh.hist';
  var UNDO_MS = 5000, SAME_MS = 2500, BATCH = 20, HIST_MAX = 400;

  var conf = OH.load(K_ST, null);          // {st, key, n, loc}
  var queue = OH.load(K_Q, []) || [];      // [{u, id, t, x, st, key}]
  var hist = OH.load(K_H, []) || [];       // [{u, id, t, st, s, nm, n}] s = wait | ok | dup | undo | bad
  var scanner = null, wantCam = false;
  var lastCode = '', lastSeen = 0;
  var inflight = null, backoff = 0, flushTimer = null, online = true, lastErr = '', blocked = '';
  var result = null, resultTimer = null, tickTimer = null;
  var need = 0, total = 0, tot = null, wake = null, keyBad = false;

  function saveQ() { OH.save(K_Q, queue); }
  function saveH() { if (hist.length > HIST_MAX) hist.length = HIST_MAX; OH.save(K_H, hist); }
  function uid() { return Date.now().toString(36) + OH.rand(5); }
  function histByU(u) { for (var i = 0; i < hist.length; i++) if (hist[i].u === u) return hist[i]; return null; }
  function keyFor(st) { return conf && conf.st === st ? conf.key : ''; }

  // ======================================================================
  // ตั้งเครื่อง
  // ======================================================================
  function readSetup(str) {
    var m = /[#&?]s=([^&#]+)&k=([0-9A-Za-z]+)/.exec(String(str || ''));
    if (!m) return null;
    var st = '';
    try { st = decodeURIComponent(m[1]); } catch (e) { st = m[1]; }
    return { st: st, key: m[2].toUpperCase() };
  }

  function applySetup(s) {
    var changed = !conf || conf.st !== s.st;
    conf = { st: s.st, key: s.key, n: changed ? '' : conf.n, loc: changed ? '' : conf.loc };
    OH.save(K_ST, conf);
    queue.forEach(function (q) { if (q.st === s.st) q.key = s.key; });   // ของค้างส่งของฐานนี้ใช้รหัสใหม่
    saveQ();
    blocked = '';
    keyBad = false;
    tot = null;
    render();
    hello(true);
    flushSoon(300);
  }

  function hello(announce) {
    if (!conf) return;
    OH.api({ a: 'hello', st: conf.st, key: conf.key }).then(function (res) {
      if (res.ok) {
        conf.n = res.st.n;
        conf.loc = res.st.loc;
        OH.save(K_ST, conf);
        need = res.need;
        total = res.nst || 0;
        tot = res.tot;
        keyBad = false;
        blocked = res.open ? '' : 'ระบบปิดการสแกนฐานอยู่ — สแกนเก็บไว้ได้ จะส่งเมื่อเปิดระบบ';
        $('setupErr').hidden = true;
        if (announce) OH.toast('ตั้งเครื่องเป็น "' + res.st.n + '" แล้ว', 'ok');
        render();
        return;
      }
      if (res.err === 'badkey') {
        blocked = res.msg;
        keyBad = true;
        $('setupErr').textContent = res.msg;
        $('setupErr').hidden = false;
        render();
      }
    }, function () {
      online = false;
      renderQ();
      setTimeout(function () { hello(announce); }, 8000);
    });
  }

  // ======================================================================
  // สแกน
  // ======================================================================
  function onCode(text) {
    var now = Date.now();
    if (text === lastCode && now - lastSeen < SAME_MS) { lastSeen = now; return; }   // QR เดิมยังค้างอยู่หน้ากล้อง
    lastCode = text;
    lastSeen = now;
    handle(text, false);
  }

  function handle(text, manual) {
    var setup = readSetup(text);
    if (setup) {
      if (conf && conf.st === setup.st && conf.key === setup.key) { feedback('dup', 'ตั้งเครื่องฐานนี้อยู่แล้ว', conf.n || ''); return; }
      applySetup(setup);
      OH.sound.ok();
      return;
    }
    var id = manual ? OH.norm(text) : OH.idFromText(text);
    if (!id) {
      feedback('bad', manual ? 'รหัสไม่ถูกต้อง' : 'QR นี้ไม่ใช่พาสปอร์ตของงาน', manual ? 'ตรวจรหัส 9 ตัวใต้ QR อีกครั้ง' : '');
      return;
    }
    if (!conf) { feedback('bad', 'ยังไม่ได้ตั้งเครื่อง', 'สแกน QR ตั้งเครื่องของฐานก่อน'); return; }
    var prev = null;
    for (var i = 0; i < hist.length; i++) {
      var h = hist[i];
      if (h.id === id && h.st === conf.st && (h.s === 'ok' || h.s === 'wait' || h.s === 'dup')) { prev = h; break; }
    }
    if (prev) { show('dup', prev, 'สแกนไปแล้ว ' + OH.hm(prev.t) + ' น.'); return; }
    var item = { u: uid(), id: id, t: Date.now(), st: conf.st, key: conf.key };
    queue.push(item);
    saveQ();
    var rec = { u: item.u, id: id, t: item.t, st: conf.st, s: 'wait', nm: '', n: 0 };
    hist.unshift(rec);
    saveH();
    show('ok', rec, 'ผ่านฐานแล้ว ✓', true);
    renderHist();
    flushSoon(120);
  }

  /** แสดงผลการสแกนล่าสุด (การ์ดใหญ่ใต้กล้อง) */
  function show(kind, rec, title, undoable) {
    OH.sound[kind === 'ok' ? 'ok' : kind === 'dup' ? 'dup' : 'bad']();
    flash(kind);
    result = { kind: kind, rec: rec, title: title, until: undoable ? Date.now() + UNDO_MS : 0 };
    renderResult();
    clearTimeout(resultTimer);
    resultTimer = setTimeout(function () { $('result').hidden = true; result = null; }, 9000);
  }

  function feedback(kind, title, sub) {
    OH.sound[kind === 'ok' ? 'ok' : kind === 'dup' ? 'dup' : 'bad']();
    flash(kind);
    result = { kind: kind, title: title, sub: sub, until: 0 };
    renderResult();
    clearTimeout(resultTimer);
    resultTimer = setTimeout(function () { $('result').hidden = true; result = null; }, 6000);
  }

  function flash(kind) {
    var f = $('flash');
    f.className = 'flash';
    void f.offsetWidth;
    f.className = 'flash ' + kind;
  }

  function renderResult() {
    var box = $('result');
    clearTimeout(tickTimer);
    if (!result) { box.hidden = true; return; }
    var r = result, rec = r.rec, kind = r.kind, title = r.title, sub = r.sub || '';
    if (rec) {
      if (rec.s === 'undo') { kind = 'undo'; title = 'ยกเลิกแล้ว'; }
      else if (rec.s === 'dup' && kind === 'ok') { kind = 'dup'; title = 'เคยผ่านฐานนี้แล้ว'; }
      else if (rec.s === 'bad') { kind = 'bad'; title = 'รหัสไม่ถูกต้อง'; }
      sub = (rec.nm ? rec.nm + ' · ' : '') + OH.fmt(rec.id);
      if (rec.n && kind !== 'undo') sub += ' · ผ่านแล้ว ' + rec.n + (total ? '/' + total : '') + ' ฐาน';
      if (rec.s === 'wait' && !rec.nm) sub += ' · กำลังส่ง…';
    }
    box.className = 'result ' + kind;
    $('rIco').textContent = kind === 'ok' ? '✅' : kind === 'dup' ? '⚠️' : kind === 'undo' ? '↩️' : '❌';
    $('rTitle').textContent = title;
    $('rSub').textContent = sub;
    box.hidden = false;
    var left = r.until - Date.now();
    var canUndo = rec && left > 0 && (rec.s === 'wait' || rec.s === 'ok');
    $('undoBtn').hidden = !canUndo;
    if (canUndo) {
      $('undoBtn').textContent = 'ยกเลิก (' + Math.ceil(left / 1000) + ')';
      tickTimer = setTimeout(renderResult, 250);
    }
  }

  function undo() {
    var rec = result && result.rec;
    if (!rec || !(rec.s === 'wait' || rec.s === 'ok')) return;
    var idx = -1;
    for (var i = 0; i < queue.length; i++) if (queue[i].u === rec.u) idx = i;
    var sending = inflight && inflight.indexOf(rec.u) >= 0;
    if (idx >= 0 && !sending) queue.splice(idx, 1);                       // ยังไม่ได้ส่ง: ตัดออกจากคิว
    else queue.push({ u: uid(), id: rec.id, t: Date.now(), x: 1, st: rec.st, key: keyFor(rec.st) || (queue[idx] || {}).key || '' });
    rec.s = 'undo';
    saveQ();
    saveH();
    lastCode = '';
    OH.sound.dup();
    result.until = 0;
    renderResult();
    renderHist();
    flushSoon(100);
  }

  // ======================================================================
  // ส่งข้อมูล
  // ======================================================================
  function flushSoon(ms) {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, ms == null ? 1500 : ms);
  }

  function flush() {
    clearTimeout(flushTimer);
    flushTimer = null;
    if (inflight || !queue.length) { renderQ(); return; }
    var first = queue[0];
    if (!first.key) first.key = keyFor(first.st);
    if (!first.key) { queue.shift(); saveQ(); flushSoon(50); return; }   // ไม่มีรหัสลับของฐานนั้นแล้ว
    var batch = queue.filter(function (q) { return q.st === first.st && q.key === first.key; }).slice(0, BATCH);
    inflight = batch.map(function (q) { return q.u; });
    renderQ();
    OH.api({
      a: 'stamp', st: first.st, key: first.key,
      items: batch.map(function (q) { return { u: q.u, id: q.id, t: q.t, x: q.x ? 1 : 0 }; })
    }, { tries: 2 }).then(function (res) {
      inflight = null;
      online = true;
      if (!res.ok) {
        lastErr = res.msg || res.err || 'ส่งไม่สำเร็จ';
        if (res.err === 'badkey' || res.err === 'closed') {
          blocked = res.msg || lastErr;
          if (res.err === 'badkey' && conf && conf.st === first.st) { keyBad = true; $('setupErr').textContent = res.msg; $('setupErr').hidden = false; }
          render();
          retryLater(30000);
          return;
        }
        retryLater();
        return;
      }
      backoff = 0;
      lastErr = '';
      blocked = '';
      if (res.need) need = res.need;
      if (res.nst) total = res.nst;
      keyBad = false;
      if (typeof res.tot === 'number' && conf && first.st === conf.st) tot = res.tot;
      var done = {}, busy = false;
      (res.res || []).forEach(function (r) {
        var q = null;
        for (var i = 0; i < batch.length; i++) if (batch[i].u === r.u) q = batch[i];
        if (!q) return;
        if (r.ok || r.err === 'badid') done[r.u] = 1; else busy = true;
        if (q.x) return;
        var rec = histByU(r.u);
        if (!rec) return;
        if (r.ok) {
          rec.nm = r.nm || '';
          rec.n = r.n || 0;
          if (rec.s !== 'undo') rec.s = r.dup ? 'dup' : 'ok';
          if (r.dup) {   // คนนี้ผ่านฐานนี้ไว้ก่อนแล้ว (เครื่องอื่น) — ห้ามยกเลิกของเดิม
            queue = queue.filter(function (z) { return !(z.x && z.id === q.id && z.st === q.st && !done[z.u]); });
            if (rec.s === 'undo') rec.s = 'dup';
          }
        } else if (r.err === 'badid') rec.s = 'bad';
      });
      queue = queue.filter(function (q) { return !done[q.u]; });
      saveQ();
      saveH();
      renderHist();
      renderHead();
      if (result && result.rec) renderResult();
      if (queue.length) flushSoon(busy ? 900 + Math.random() * 1200 : 150);
      else renderQ();
    }, function () {
      inflight = null;
      online = false;
      lastErr = '';
      retryLater();
    });
  }

  function retryLater(min) {
    backoff = Math.min(backoff ? backoff * 2 : 2000, 30000);
    flushSoon(Math.max(backoff, min || 0));
    renderQ();
  }

  // ======================================================================
  // แสดงผล
  // ======================================================================
  function render() {
    renderHead();
    renderQ();
    renderHist();
    $('setupCard').hidden = !!(conf && !keyBad);
  }

  function renderHead() {
    if (!conf) {
      $('stName').textContent = 'เครื่องประจำฐาน';
      $('stLoc').textContent = 'ยังไม่ได้ตั้งเครื่อง';
      $('totBox').hidden = true;
      return;
    }
    $('stName').textContent = conf.n || ('ฐาน ' + conf.st);
    var mine = 0;
    hist.forEach(function (h) { if (h.st === conf.st && (h.s === 'ok' || h.s === 'wait')) mine++; });
    $('stLoc').textContent = (conf.loc ? '📍 ' + conf.loc + ' · ' : '') + 'เครื่องนี้สแกน ' + mine + ' คน';
    $('totBox').hidden = tot == null;
    if (tot != null) $('stTot').textContent = tot;
    document.title = (conf.n || 'ฐาน ' + conf.st) + ' · สแกน';
  }

  function renderQ() {
    var bar = $('qbar'), n = queue.length, t;
    if (blocked) { bar.className = 'qbar off'; t = blocked + (n ? ' (รอส่ง ' + n + ')' : ''); }
    else if (!n) { bar.className = 'qbar'; t = online ? 'ส่งข้อมูลครบแล้ว · พร้อมสแกน' : 'พร้อมสแกน (ยังไม่ได้เชื่อมต่อ)'; }
    else if (!online) { bar.className = 'qbar off'; t = 'ออฟไลน์ — เก็บไว้ในเครื่อง ' + n + ' รายการ จะส่งเองเมื่อเน็ตกลับมา'; }
    else { bar.className = 'qbar wait'; t = (inflight ? 'กำลังส่ง ' : 'รอส่ง ') + n + ' รายการ…' + (lastErr ? ' (' + lastErr + ')' : ''); }
    $('qText').textContent = t;
  }

  function renderHist() {
    var list = hist.slice(0, 80);
    var label = { wait: 'รอส่ง', ok: 'ผ่าน', dup: 'เคยผ่านแล้ว', undo: 'ยกเลิก', bad: 'รหัสผิด' };
    $('hist').innerHTML = list.length ? list.map(function (h) {
      var other = conf && h.st !== conf.st ? ' <small class="muted">(ฐาน ' + esc(h.st) + ')</small>' : '';
      return '<div class="hi' + (h.s === 'undo' ? ' undone' : '') + '"><span class="t">' + OH.hm(h.t) + '</span>' +
        '<span class="n">' + esc(h.nm || '—') + other + '</span><span class="c">' + OH.fmt(h.id) + '</span>' +
        '<span class="s ' + h.s + '">' + label[h.s] + '</span></div>';
    }).join('') : '<p class="muted sm">ยังไม่มีการสแกน</p>';
    var n = 0;
    hist.forEach(function (h) { if (conf && h.st === conf.st && (h.s === 'ok' || h.s === 'wait')) n++; });
    $('histCount').textContent = conf ? n + ' คน' : '';
    renderHead();
  }

  // ======================================================================
  // กล้อง
  // ======================================================================
  function camState(s, msg) {
    if (s === 'running') {
      $('camStart').hidden = true;
      $('camMsg').hidden = true;
      $('camSwitch').hidden = false;
    } else if (s === 'error') {
      $('camStart').hidden = false;
      $('camHint').textContent = msg;
      $('camSwitch').hidden = true;
    } else if (s === 'starting') {
      $('camHint').textContent = 'กำลังเปิดกล้อง…';
    } else if (s === 'stopped') {
      $('camStart').hidden = false;
      $('camHint').textContent = 'กดเพื่อสแกนต่อ';
      $('camSwitch').hidden = true;
    }
  }

  function startCam() {
    OH.sound.unlock();
    wantCam = true;
    scanner.start().then(keepAwake, function () { /* ข้อความขึ้นแล้ว */ });
  }

  function keepAwake() {
    try {
      if (navigator.wakeLock && !wake) {
        navigator.wakeLock.request('screen').then(function (w) {
          wake = w;
          w.addEventListener('release', function () { wake = null; });
        }, function () { /* ไม่รองรับ */ });
      }
    } catch (e) { /* ignore */ }
  }

  // ======================================================================
  // เริ่ม
  // ======================================================================
  scanner = window.OHScanner($('video'), onCode, camState);
  $('camBtn').onclick = startCam;
  $('camSwitch').onclick = function () { scanner.switchCam().catch(function () { /* ข้อความขึ้นแล้ว */ }); };
  $('undoBtn').onclick = undo;
  $('manForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    OH.sound.unlock();
    var v = $('manCode').value.trim();
    if (!v) return;
    handle(v, true);
    $('manCode').value = '';
  });
  $('resetBtn').onclick = function () {
    if (!confirm('ล้างการตั้งค่าเครื่องนี้ แล้วสแกน QR ตั้งเครื่องใหม่?\n(รายการที่ยังไม่ได้ส่งจะส่งต่อให้เอง)')) return;
    conf = null;
    OH.save(K_ST, null);
    blocked = '';
    tot = null;
    render();
  };
  if (OH.notReady()) return;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      if (scanner.isRunning()) scanner.stop();
    } else {
      if (wantCam) scanner.start().then(keepAwake, function () { /* ignore */ });
      if (queue.length) { backoff = 0; flushSoon(300); }
      if (conf && !blocked) hello(false);
    }
  });
  window.addEventListener('online', function () { backoff = 0; online = true; flushSoon(200); });
  setInterval(function () { if (queue.length && !inflight && !flushTimer) flush(); }, 15000);

  var setup = readSetup(location.hash);
  if (setup) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    applySetup(setup);
  } else {
    render();
    if (conf) hello(false);
    if (queue.length) flushSoon(500);
  }
  OH.sw();
})();
