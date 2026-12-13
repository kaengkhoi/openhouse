/* หลังบ้าน (PIN) — ภาพรวม · ค้นหา/แก้ไข (จุดช่วยเหลือ) · QR ตั้งเครื่องประจำฐาน + ป้ายทางเข้า · บัตร QR กระดาษ · ตัวอย่างเกียรติบัตร */
(function () {
  'use strict';
  var $ = OH.$, esc = OH.esc;
  var K_ADM = 'oh.adm';
  var PREFIXES = ['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว', 'นาง'];
  var token = OH.load(K_ADM, '') || '';
  var cfg = null, tab = 'dash', dashTimer = null, stations = null, scanner = null;

  // ======================================================================
  // เรียก API ด้วยโทเคนหลังบ้าน
  // ======================================================================
  function api(body) {
    body.token = token;
    return OH.api(body).then(function (res) {
      if (res && res.err === 'auth') { logout(true); throw new Error(res.msg || 'auth'); }
      return res;
    });
  }

  function fail(where) {
    return function (e) { OH.toast((where ? where + ': ' : '') + ((e && e.message) || 'เชื่อมต่อไม่ได้'), 'bad', 4000); };
  }

  // ======================================================================
  // เข้า/ออก
  // ======================================================================
  $('loginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var pin = $('pin').value.trim();
    if (!pin) return;
    $('loginBtn').disabled = true;
    $('loginErr').hidden = true;
    OH.api({ a: 'login', pin: pin }, { tries: 1 }).then(function (res) {
      $('loginBtn').disabled = false;
      if (!res.ok) { $('loginErr').textContent = res.msg || 'เข้าสู่ระบบไม่สำเร็จ'; $('loginErr').hidden = false; return; }
      token = res.token;
      OH.save(K_ADM, token);
      $('pin').value = '';
      enter();
    }, function () {
      $('loginBtn').disabled = false;
      $('loginErr').textContent = 'เชื่อมต่อไม่ได้ — ตรวจอินเทอร์เน็ต';
      $('loginErr').hidden = false;
    });
  });

  function enter() {
    $('vLogin').hidden = true;
    $('vMain').hidden = false;
    $('logoutBtn').hidden = false;
    OH.api({ a: 'boot' }).then(function (res) {
      if (res.ok && res.cfg) {
        cfg = res.cfg;
        $('evName').textContent = cfg.ev;
        document.title = 'หลังบ้าน · ' + cfg.ev;
      }
    }, function () { /* ใช้ทีหลัง */ });
    setTab(tab);
  }

  function logout(expired) {
    if (!expired && token) OH.api({ a: 'logout', token: token }, { tries: 1 }).catch(function () { /* ignore */ });
    token = '';
    OH.save(K_ADM, '');
    clearTimeout(dashTimer);
    $('vMain').hidden = true;
    $('vLogin').hidden = false;
    $('logoutBtn').hidden = true;
    if (expired) { $('loginErr').textContent = 'เซสชันหมดอายุ กรุณาใส่ PIN อีกครั้ง'; $('loginErr').hidden = false; }
  }
  $('logoutBtn').onclick = function () { logout(false); };

  // ======================================================================
  // แท็บ
  // ======================================================================
  var TABS = { dash: 'tDash', find: 'tFind', st: 'tSt', cards: 'tCards', cert: 'tCert' };
  function setTab(t) {
    tab = t;
    Object.keys(TABS).forEach(function (k) { $(TABS[k]).hidden = k !== t; });
    Array.prototype.forEach.call($('tabs').children, function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === t); });
    if (t === 'dash') loadDash(false);
    else clearTimeout(dashTimer);
    if (t === 'st') loadStations();
    if (t === 'cards') loadBatches();
    if (t === 'cert') certPreview(false);
    if (t === 'find') setTimeout(function () { $('findQ').focus(); }, 50);
  }
  $('tabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-tab]');
    if (b) setTab(b.getAttribute('data-tab'));
  });

  // ======================================================================
  // ภาพรวม
  // ======================================================================
  function loadDash(fresh) {
    clearTimeout(dashTimer);
    $('dashRefresh').disabled = true;
    api({ a: 'dash', fresh: fresh ? 1 : 0 }).then(function (d) {
      $('dashRefresh').disabled = false;
      if (!d.ok) { $('dashTime').textContent = d.msg || 'โหลดไม่สำเร็จ'; schedule(); return; }
      renderDash(d);
      schedule();
    }, function () {
      $('dashRefresh').disabled = false;
      $('dashTime').textContent = 'เชื่อมต่อไม่ได้ — จะลองใหม่เอง';
      schedule();
    });
  }
  function schedule() {
    clearTimeout(dashTimer);
    dashTimer = setTimeout(function () {
      if (tab === 'dash' && token && document.visibilityState === 'visible') loadDash(false); else schedule();
    }, 30000);
  }
  $('dashRefresh').onclick = function () { loadDash(true); };

  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  function num(n) { return Number(n || 0).toLocaleString('th-TH'); }

  function bars(list, label, value, extra) {
    if (!list.length) return '<p class="muted sm">ยังไม่มีข้อมูล</p>';
    var max = 1;
    list.forEach(function (x) { max = Math.max(max, value(x)); });
    return list.map(function (x) {
      var v = value(x);
      return '<div class="hbar"><span class="l" title="' + esc(label(x)) + '">' + esc(label(x)) + '</span>' +
        '<span class="b"><i style="width:' + (v / max * 100) + '%"></i></span><span class="v">' + num(v) + (extra ? extra(x) : '') + '</span></div>';
    }).join('');
  }

  function renderDash(d) {
    $('evName').textContent = d.ev;
    $('dashTime').textContent = 'ข้อมูล ณ ' + d.t.slice(11, 16) + ' น. · อัปเดตเองทุก 30 วินาที';
    if (d.sheet) { $('sheetLink').href = d.sheet; $('sheetLink').hidden = false; }
    var k = [
      [d.reg, 'ลงทะเบียน (มีชื่อ)'],
      [d.any, 'ผ่านอย่างน้อย 1 ฐาน'],
      [d.pass, 'ผ่านเกณฑ์ ' + d.need + '/' + d.nst + ' ฐาน'],
      [d.sv, 'ทำแบบประเมินแล้ว'],
      [d.ct, 'รับเกียรติบัตรแล้ว'],
      [d.cardUsed + '<small style="font-size:.9rem;color:#64748b"> / ' + num(d.card) + '</small>', 'บัตรกระดาษที่ใช้แล้ว / ทั้งหมด']
    ];
    $('kpis').innerHTML = k.map(function (x) {
      return '<div class="kpi"><b>' + (typeof x[0] === 'number' ? num(x[0]) : x[0]) + '</b><span>' + esc(x[1]) + '</span></div>';
    }).join('');
    var notReady = (d.ready || []).filter(function (r) { return !r.ok; });
    $('readyCard').hidden = !notReady.length;
    $('ready').innerHTML = (d.ready || []).map(function (r) {
      return '<li class="' + (r.ok ? 'yes' : 'no') + '">' + (r.ok ? '✅ ' : '⚠️ ') + esc(r.t) + '</li>';
    }).join('');
    $('stBars').innerHTML = bars(d.st, function (x) { return x.n; }, function (x) { return x.k; });
    $('hrBars').innerHTML = d.hr.length ? bars(d.hr, function (x) { return x.h + ':00 น.'; }, function (x) { return x.s; },
      function (x) { return '<small class="muted" style="font-weight:400"> ฐาน · ' + num(x.r) + ' ลงทะเบียน</small>'; }) : '<p class="muted sm">ยังไม่มีข้อมูล</p>';
    $('hrBars').querySelectorAll('.hbar').forEach(function (el) { el.style.gridTemplateColumns = '80px 1fr 150px'; });
    $('lvBars').innerHTML = bars(d.lv, function (x) { return x.k; }, function (x) { return x.n; });
    $('schBars').innerHTML = bars(d.sch, function (x) { return x.k; }, function (x) { return x.n; });
    $('schCount').textContent = d.nsch ? '(' + num(d.nsch) + ' โรงเรียน' + (d.nsch > d.sch.length ? ' · แสดง ' + d.sch.length + ' อันดับแรก' : '') + ')' : '';
    renderSurvey(d.svy);
  }

  function renderSurvey(s) {
    if (!s) { $('svBox').innerHTML = ''; return; }
    $('svCount').textContent = '(' + num(s.n) + ' คน)';
    var lk = s.q.filter(function (q) { return q.t === 'ระดับ 5'; });
    var html = '';
    if (lk.length) {
      html += '<table class="t"><tr><th>ข้อ</th><th>คำถาม</th><th class="n">n</th><th class="n">x̄</th><th class="n">S.D.</th><th>แปลผล</th></tr>' +
        lk.map(function (q) {
          return '<tr><td>' + esc(q.k) + '</td><td>' + esc(q.q) + '</td><td class="n">' + num(q.n) + '</td><td class="n">' +
            (q.n ? q.mean.toFixed(2) : '–') + '</td><td class="n">' + (q.n ? q.sd.toFixed(2) : '–') + '</td><td>' + (q.lvl || '–') + '</td></tr>';
        }).join('') +
        (s.all && s.all.n ? '<tr><td></td><td><b>ภาพรวม</b></td><td class="n">' + num(s.all.n) + '</td><td class="n"><b>' + s.all.mean.toFixed(2) +
          '</b></td><td class="n">' + s.all.sd.toFixed(2) + '</td><td><b>' + s.all.lvl + '</b></td></tr>' : '') + '</table>' +
        '<p class="hint">x̄ 4.51–5.00 มากที่สุด · 3.51–4.50 มาก · 2.51–3.50 ปานกลาง · 1.51–2.50 น้อย · 1.00–1.50 น้อยที่สุด · S.D. แบบตัวอย่าง (n − 1) · คนละ 1 ชุด (ชุดแรก)</p>';
    }
    s.q.filter(function (q) { return q.t === 'เลือก 1' || q.t === 'เลือกหลายข้อ'; }).forEach(function (q) {
      var base = q.t === 'เลือก 1' ? q.n : s.n;
      html += '<div style="margin-top:14px"><b>ข้อ ' + esc(q.k) + '. ' + esc(q.q) + '</b>' + (q.t === 'เลือกหลายข้อ' ? ' <small class="muted">(ตอบได้หลายข้อ)</small>' : '') +
        bars(q.opts || [], function (x) { return x.k; }, function (x) { return x.n; }, function (x) { return '<small class="muted" style="font-weight:400"> (' + pct(x.n, base) + '%)</small>'; }) + '</div>';
    });
    var txt = s.q.filter(function (q) { return q.t === 'ข้อความ'; });
    if (txt.length) html += '<p class="muted sm" style="margin-top:12px">คำตอบแบบข้อความ: ' + txt.map(function (q) { return 'ข้อ ' + esc(q.k) + ' (' + num(q.n) + ' คำตอบ)'; }).join(' · ') + ' — อ่านได้ที่แท็บ "คำตอบแบบประเมิน" ในชีต</p>';
    $('svBox').innerHTML = html || '<p class="muted sm">ยังไม่มีคำถาม</p>';
  }

  // ======================================================================
  // ค้นหา / แก้ไข
  // ======================================================================
  $('findForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var q = $('findQ').value.trim();
    if (!q) return;
    var id = OH.norm(q) || OH.idFromText(q);
    if (id) { openPerson(id); return; }
    $('findRes').innerHTML = '<p class="muted sm"><span class="spin sm"></span> กำลังค้นหา…</p>';
    api({ a: 'search', q: q }).then(function (res) {
      if (!res.ok) { $('findRes').innerHTML = '<p class="err">' + esc(res.msg || 'ค้นหาไม่สำเร็จ') + '</p>'; return; }
      if (!res.rows.length) { $('findRes').innerHTML = '<p class="muted sm">ไม่พบ</p>'; return; }
      $('findRes').innerHTML = res.rows.map(function (r) {
        return '<div class="r" data-id="' + r.id + '"><div class="m"><b>' + esc(r.nm || '(ยังไม่มีชื่อ)') + '</b><small>' +
          esc([r.sc, r.lv].filter(Boolean).join(' · ')) + '</small></div><span class="tag">' + r.pass + ' ฐาน</span>' +
          (r.sv ? '<span class="tag ok">ประเมินแล้ว</span>' : '') + (r.card ? '<span class="tag">บัตร</span>' : '') +
          '<span class="muted sm" style="font-family:var(--mono)">' + OH.fmt(r.id) + '</span></div>';
      }).join('') + (res.more ? '<p class="muted sm">แสดง 50 รายการแรก — พิมพ์ให้เจาะจงขึ้น</p>' : '');
    }, fail('ค้นหา'));
  });
  $('findRes').addEventListener('click', function (ev) {
    var r = ev.target.closest('[data-id]');
    if (r) openPerson(r.getAttribute('data-id'));
  });

  function openPerson(id) {
    var box = $('person');
    box.hidden = false;
    box.innerHTML = '<p class="muted"><span class="spin sm"></span> กำลังโหลด ' + OH.fmt(id) + '…</p>';
    api({ a: 'get', id: id }).then(function (res) {
      if (!res.ok) { box.innerHTML = '<p class="err">' + esc(res.msg || 'ไม่พบ') + '</p>'; return; }
      renderPerson(res.me);
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, fail('โหลดข้อมูล'));
  }

  function options(list, curVal) {
    var all = list.slice();
    if (curVal && all.indexOf(curVal) < 0) all.unshift(curVal);
    return '<option value="">—</option>' + all.map(function (x) {
      return '<option' + (x === curVal ? ' selected' : '') + '>' + esc(x) + '</option>';
    }).join('');
  }

  function renderPerson(me) {
    var sts = (cfg && cfg.st) || [];
    var box = $('person');
    box.innerHTML =
      '<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">' +
      '<div style="width:150px;flex:none"><div class="qr" style="width:150px">' + OH.qrSvg(OH.passUrl(me.id)) + '</div></div>' +
      '<div style="flex:1;min-width:230px"><div class="code" style="margin-top:0">' + OH.fmt(me.id) + '</div>' +
      '<div class="muted sm">' + esc(me.ch || 'ยังไม่ได้ลงทะเบียน') + (me.batch ? ' ชุด ' + esc(me.batch) : '') +
      (me.at ? ' · ลงทะเบียน ' + esc(me.at.slice(11, 16)) + ' น.' : '') + (me.claimed ? ' · ผูกกับมือถือแล้ว' : '') + '</div>' +
      '<div class="sm" style="margin-top:4px">ผ่าน <b>' + me.pass + '</b>/' + sts.length + ' ฐาน · แบบประเมิน: ' +
      (me.svAt ? '✅ ' + esc(me.svAt.slice(11, 16)) : '—') + ' · เกียรติบัตร: ' + (me.ctAt ? '✅ ' + esc(me.ctAt.slice(11, 16)) : '—') + '</div>' +
      '<div class="btns"><a class="btn sm" href="' + esc(OH.passUrl(me.id)) + '" target="_blank" rel="noopener">เปิดพาสปอร์ต ↗</a>' +
      '<button class="btn sm ghost" type="button" id="pClose">ปิด</button></div></div></div>' +
      '<form id="pForm" style="margin-top:6px">' +
      '<div class="row2"><div><label class="lb">คำนำหน้า</label><select id="pPre">' + options(PREFIXES, me.p) + '</select></div>' +
      '<div><label class="lb">ระดับชั้น</label><select id="pLv">' + options((cfg && cfg.lv) || [], me.lv) + '</select></div></div>' +
      '<div class="row2"><div><label class="lb">ชื่อ</label><input id="pF" maxlength="50" value="' + esc(me.f) + '"></div>' +
      '<div><label class="lb">นามสกุล</label><input id="pL" maxlength="60" value="' + esc(me.l) + '"></div></div>' +
      '<label class="lb">โรงเรียน</label><input id="pSc" maxlength="120" value="' + esc(me.sc) + '">' +
      '<label class="lb">หมายเหตุ</label><input id="pNote" maxlength="200" value="' + esc(me.note) + '">' +
      '<button class="btn primary block" type="submit">💾 บันทึกข้อมูล</button></form>' +
      '<h3 style="margin-top:16px">ผ่านฐาน <small class="muted">(ติ๊กแทนครูประจำฐานได้)</small></h3>' +
      sts.map(function (s) {
        var t = me.st[s.c];
        return '<label class="chk"><input type="checkbox" data-st="' + esc(s.c) + '"' + (t ? ' checked' : '') + '><span class="m">' +
          esc(s.n) + (s.loc ? ' <small>· ' + esc(s.loc) + '</small>' : '') + '</span><small>' + (t ? esc(t) + ' น.' : '') + '</small></label>';
      }).join('');
    $('pClose').onclick = function () { box.hidden = true; };
    $('pForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var body = { a: 'edit', id: me.id, p: $('pPre').value, f: $('pF').value, l: $('pL').value, sc: $('pSc').value, lv: $('pLv').value, note: $('pNote').value };
      api(body).then(function (res) {
        if (!res.ok) { OH.toast(res.msg || 'บันทึกไม่สำเร็จ', 'bad', 4000); return; }
        renderPerson(res.me);
        OH.toast('บันทึกแล้ว', 'ok');
      }, fail('บันทึก'));
    });
    Array.prototype.forEach.call(box.querySelectorAll('input[data-st]'), function (cb) {
      cb.addEventListener('change', function () {
        var on = cb.checked;
        if (!on && !confirm('ยกเลิกการผ่านฐานนี้?')) { cb.checked = true; return; }
        cb.disabled = true;
        api({ a: 'setst', id: me.id, st: cb.getAttribute('data-st'), on: on ? 1 : 0 }).then(function (res) {
          if (!res.ok) { OH.toast(res.msg || 'บันทึกไม่สำเร็จ', 'bad'); cb.checked = !on; cb.disabled = false; return; }
          renderPerson(res.me);
        }, function (e) { cb.checked = !on; cb.disabled = false; fail('บันทึก')(e); });
      });
    });
  }

  // สแกน QR หาคน (จุดช่วยเหลือ)
  $('findScan').onclick = function () {
    $('scanOv').hidden = false;
    $('camMsg').hidden = true;
    if (!scanner) {
      scanner = window.OHScanner($('video'), function (text) {
        var id = OH.idFromText(text);
        if (!id) return;
        OH.sound.ok();
        closeScan();
        $('findQ').value = OH.fmt(id);
        openPerson(id);
      }, function (s, msg) {
        if (s === 'error') { $('camMsg').textContent = msg; $('camMsg').hidden = false; }
      });
    }
    OH.sound.unlock();
    scanner.start().catch(function () { /* ข้อความขึ้นแล้ว */ });
  };
  function closeScan() { $('scanOv').hidden = true; if (scanner) scanner.stop(); }
  $('scanClose').onclick = closeScan;

  // ======================================================================
  // ฐาน + QR ตั้งเครื่อง
  // ======================================================================
  function setupUrl(s) { return OH.base + 'staff.html#s=' + encodeURIComponent(s.c) + '&k=' + s.key; }

  function loadStations() {
    $('stList').innerHTML = '<p class="muted sm"><span class="spin sm"></span> กำลังโหลด…</p>';
    api({ a: 'stations' }).then(function (res) {
      if (!res.ok) { $('stList').innerHTML = '<p class="err">' + esc(res.msg || 'โหลดไม่สำเร็จ') + '</p>'; return; }
      stations = res.st;
      $('stList').innerHTML = res.st.map(function (s) {
        return '<div class="s"' + (s.on ? '' : ' style="opacity:.5"') + '><div class="qq">' + OH.qrSvg(setupUrl(s), 'L') + '</div>' +
          '<div class="m"><b>' + esc(s.n) + '</b> <small class="muted">(รหัส ' + esc(s.c) + ')</small>' + (s.on ? '' : ' <span class="tag warn">ปิดใช้</span>') +
          '<div class="muted sm">' + esc(s.loc || 'ยังไม่ได้ใส่สถานที่') + (s.on ? ' · ผ่านแล้ว ' + num(s.tot) + ' คน' : '') + '</div>' +
          '<div class="btns"><a class="btn sm" href="' + esc(setupUrl(s)) + '" target="_blank" rel="noopener">เปิดหน้าเครื่องฐาน ↗</a>' +
          '<button class="btn sm ghost" type="button" data-print="' + esc(s.c) + '">🖨 พิมพ์</button>' +
          '<button class="btn sm danger" type="button" data-rekey="' + esc(s.c) + '">เปลี่ยนรหัสลับ</button></div></div></div>';
      }).join('') || '<p class="muted">ยังไม่มีฐาน — ใส่ที่แท็บ "ฐาน" ในชีต</p>';
    }, fail('โหลดฐาน'));
  }
  $('stReload').onclick = loadStations;
  $('stList').addEventListener('click', function (ev) {
    var p = ev.target.closest('[data-print]'), r = ev.target.closest('[data-rekey]');
    if (p) printStations(stations.filter(function (s) { return s.c === p.getAttribute('data-print'); }));
    if (r) {
      var c = r.getAttribute('data-rekey');
      if (!confirm('เปลี่ยนรหัสลับของฐานนี้?\nQR ตั้งเครื่องเดิมจะใช้ไม่ได้ทันที เครื่องที่ตั้งไว้แล้วต้องสแกน QR ใหม่\n(ใช้เมื่อ QR ตั้งเครื่องหลุดไปถึงผู้ร่วมงาน)')) return;
      api({ a: 'rekey', st: c }).then(function (res) {
        if (!res.ok) { OH.toast(res.msg || 'ไม่สำเร็จ', 'bad'); return; }
        OH.toast('เปลี่ยนรหัสลับแล้ว — พิมพ์ QR ตั้งเครื่องใหม่', 'ok', 4000);
        loadStations();
      }, fail('เปลี่ยนรหัส'));
    }
  });
  $('printSt').onclick = function () {
    if (!stations) { loadStations(); return; }
    printStations(stations.filter(function (s) { return s.on; }));
  };
  $('printPoster').onclick = function () {
    var ev = (cfg && cfg.ev) || 'Open House';
    doPrint('<div class="pp poster"><img class="lg" src="img/logo.png" alt=""><div class="h1">' + esc(ev) + '</div>' +
      '<div class="h2">📱 สแกนลงทะเบียน รับพาสปอร์ตสะสมฐาน</div><div class="pq">' + OH.qrSvg(OH.base, 'M') + '</div>' +
      '<div class="u">' + esc(OH.base) + '</div>' +
      '<ol><li>สแกน QR ด้วยกล้องมือถือ แล้วกรอกชื่อ-โรงเรียน</li><li>ทำกิจกรรมแต่ละฐาน แล้วให้ครูสแกน QR ในมือถือ</li>' +
      '<li>ทำแบบประเมิน + ผ่านครบเกณฑ์ รับเกียรติบัตรออนไลน์</li></ol>' +
      '<p style="font-size:12pt;color:#555;margin-top:6mm">ไม่มีมือถือ / แบตหมด รับบัตร QR กระดาษได้ที่จุดช่วยเหลือ</p></div>');
  };

  /** ป้ายค้นหาเกียรติบัตรภายหลัง (cert.html) — ติดทางออก หรือโพสต์ลิงก์/QR หลังจบงาน */
  $('printCertPoster').onclick = function () {
    var ev = (cfg && cfg.ev) || 'Open House', url = OH.base + 'cert.html';
    doPrint('<div class="pp poster"><img class="lg" src="img/logo.png" alt=""><div class="h1">' + esc(ev) + '</div>' +
      '<div class="h2">🏅 ค้นหา / พิมพ์เกียรติบัตรภายหลัง</div><div class="pq">' + OH.qrSvg(url, 'M') + '</div>' +
      '<div class="u">' + esc(url) + '</div>' +
      '<ol><li>สแกน QR หรือเปิดลิงก์ — มือถือหรือคอมพิวเตอร์ก็ได้</li><li>กรอกชื่อ-นามสกุลตามที่ลงทะเบียน</li>' +
      '<li>บันทึกรูป หรือพิมพ์เกียรติบัตร (A4 แนวนอน)</li></ol>' +
      '<p style="font-size:12pt;color:#555;margin-top:6mm">รับได้เมื่อทำแบบประเมิน + ผ่านฐานครบเกณฑ์</p></div>');
  };

  function printStations(list) {
    if (!list.length) { OH.toast('ไม่มีฐานที่เปิดใช้', 'bad'); return; }
    var ev = (cfg && cfg.ev) || 'Open House';
    var pages = [];
    for (var i = 0; i < list.length; i += 2) {
      pages.push('<div class="pp half">' + list.slice(i, i + 2).map(function (s) {
        return '<div class="pst"><div class="h1">' + esc(ev) + ' · QR ตั้งเครื่องประจำฐาน</div><div class="h2">' + esc(s.n) + '</div>' +
          '<div class="h3">' + esc(s.loc || '') + '</div><div class="pq">' + OH.qrSvg(setupUrl(s), 'M') + '</div>' +
          '<div class="st">1) ครูประจำฐานสแกน QR นี้ด้วยกล้องมือถือ → เปิดหน้าเครื่องประจำฐาน<br>' +
          '2) กด "เริ่มสแกน" แล้วอนุญาตกล้อง · 3) ผู้ร่วมงานทำกิจกรรมเสร็จ สแกน QR ในมือถือ/บัตรของเขา</div>' +
          '<div class="wn">⚠️ QR นี้เป็นรหัสลับของฐาน — เก็บไว้กับครู ห้ามติดให้ผู้ร่วมงานเห็น</div></div>';
      }).join('') + '</div>');
    }
    doPrint(pages.join(''));
  }

  // ======================================================================
  // บัตร QR กระดาษ
  // ======================================================================
  function loadBatches() {
    api({ a: 'cardlist' }).then(function (res) {
      if (!res.ok) { $('batchList').innerHTML = '<p class="err">' + esc(res.msg || 'โหลดไม่สำเร็จ') + '</p>'; return; }
      $('batchList').innerHTML = res.batches.length ? res.batches.map(function (b) {
        return '<div class="s" style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line)">' +
          '<div style="flex:1"><b>ชุด ' + esc(b.b) + '</b> · ' + num(b.ids.length) + ' ใบ <small class="muted">· ใช้แล้ว ' + num(b.used) + '</small></div>' +
          '<button class="btn sm" type="button" data-batch="' + esc(b.b) + '">🖨 พิมพ์ซ้ำ</button></div>';
      }).join('') : '<p class="muted sm">ยังไม่มีบัตร</p>';
      $('batchList').onclick = function (ev) {
        var x = ev.target.closest('[data-batch]');
        if (!x) return;
        var b = res.batches.filter(function (z) { return z.b === x.getAttribute('data-batch'); })[0];
        if (b) printCards(b.ids, res.ev, b.b);
      };
    }, fail('โหลดชุดบัตร'));
  }

  $('cardForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var n = Math.floor(Number($('cardN').value));
    if (!(n >= 1 && n <= 500)) { OH.toast('ใส่จำนวน 1–500 ใบ', 'bad'); return; }
    if (!confirm('สร้างบัตร QR กระดาษชุดใหม่ ' + n + ' ใบ (' + Math.ceil(n / 10) + ' แผ่น A4)?')) return;
    var btn = ev.target.querySelector('button');
    btn.disabled = true;
    api({ a: 'cards', n: n }).then(function (res) {
      btn.disabled = false;
      if (!res.ok) { OH.toast(res.msg || 'สร้างไม่สำเร็จ', 'bad', 4000); return; }
      OH.toast('สร้างบัตรชุด ' + res.batch + ' แล้ว ' + res.ids.length + ' ใบ', 'ok');
      printCards(res.ids, res.ev, res.batch);
      loadBatches();
    }, function (e) { btn.disabled = false; fail('สร้างบัตร')(e); });
  });

  function printCards(ids, ev, batch) {
    var pages = [];
    for (var i = 0; i < ids.length; i += 10) {
      pages.push('<div class="pp cards">' + ids.slice(i, i + 10).map(function (id) {
        return '<div class="pcard"><div class="pq">' + OH.qrSvg(OH.passUrl(id), 'M') + '</div><div class="pt">' +
          '<div class="pe"><img class="lg" src="img/logo-s.png" alt=""><span>' + esc(ev) + '</span></div>' +
          '<div class="pk">บัตรพาสปอร์ตสะสมฐาน (สำรอง)</div><div class="pc">' + OH.fmt(id) + '</div>' +
          '<div class="pl">ชื่อ</div><div class="pl">โรงเรียน</div>' +
          '<div class="ps">ทำกิจกรรมเสร็จ ยื่นบัตรให้ครูประจำฐานสแกน · ใช้มือถือสแกนบัตรเพื่อลงชื่อ ดูสถานะ รับเกียรติบัตร · ชุด ' + esc(batch) + '</div></div></div>';
      }).join('') + '</div>');
    }
    doPrint(pages.join(''));
  }

  function doPrint(html) {
    $('print').innerHTML = html;
    var imgs = $('print').querySelectorAll('img'), left = imgs.length;
    function go() { setTimeout(function () { window.print(); }, 150); }
    if (!left) { go(); return; }
    var done = false;
    function one() { left--; if (left <= 0 && !done) { done = true; go(); } }
    Array.prototype.forEach.call(imgs, function (im) { if (im.complete) one(); else { im.onload = one; im.onerror = one; } });
    setTimeout(function () { if (!done) { done = true; go(); } }, 2500);
  }

  // ======================================================================
  if (OH.notReady()) return;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && tab === 'dash' && token) loadDash(false);
  });
  if (token) enter();

  // ======================================================================
  // เกียรติบัตร — วาดตัวอย่างจากค่าตั้งจริงด้วยชื่อทดลอง (ตรวจแบบก่อนงาน / หลังเปลี่ยนภาพ)
  // ======================================================================
  var cpSeq = 0, cpUrl = '', SAMPLE_ID = 'XXXXXXXXX';

  function loadCfg(fresh) {
    if (cfg && !fresh) return Promise.resolve(cfg);
    return OH.api({ a: 'boot' }).then(function (res) {
      if (res.ok && res.cfg) {
        cfg = res.cfg;
        $('evName').textContent = cfg.ev;
      }
      if (!cfg) throw new Error((res && res.msg) || 'โหลดค่าตั้งไม่ได้');
      return cfg;
    });
  }

  function sample() { return { f: $('cpName').value.trim() || 'เด็กชายน้ำใส ทองแท้', l: '', id: SAMPLE_ID }; }

  /** รายการตรวจแบบ: ไฟล์ภาพ ความละเอียด สัดส่วน A4 และกรอบชื่อ */
  function certInfo(ce) {
    var box = $('cpInfo');
    function li(ok, t) { return '<li class="' + (ok ? 'yes' : 'no') + '">' + (ok ? '✅ ' : '⚠️ ') + t + '</li>'; }
    if (!ce.bg) {
      box.innerHTML = li(true, 'ใช้แบบของระบบ (ข้อความจากแท็บ "ตั้งค่า") — ถ้าจะใช้ภาพที่ออกแบบเอง ใส่ชื่อไฟล์ที่ "เกียรติบัตร: ไฟล์ภาพพื้นหลัง"');
      return;
    }
    var html = li(!!ce.nb, ce.nb ? 'กรอบชื่อ ' + esc(ce.nb.join(', ')) + ' (ซ้าย, บน, กว้าง, สูง %)' : 'ยังไม่ได้ตั้งกรอบชื่อ — ใส่ "ซ้าย, บน, กว้าง, สูง" ที่ "เกียรติบัตร: ตำแหน่งชื่อบนภาพ (%)"');
    box.innerHTML = li(true, 'ภาพ img/' + esc(ce.bg) + ' — กำลังตรวจ…') + html;
    var im = new Image();
    im.onload = function () {
      var w = im.naturalWidth, h = im.naturalHeight, r = w / h;
      var first = li(true, 'ภาพ img/' + esc(ce.bg) + ' ' + w + '×' + h + ' px');
      if (w < 2000) first += li(false, 'ความละเอียดต่ำ พิมพ์ A4 แล้วอาจไม่คม — ภาพจริงควรกว้าง 2339 px ขึ้นไป (A4 แนวนอน 200 dpi)');
      if (Math.abs(r - 1.4142) > 0.03) first += li(false, 'สัดส่วนภาพไม่ใช่ A4 แนวนอน (กว้าง:สูง ควรเป็น 1.414 ตอนนี้ ' + r.toFixed(3) + ') พิมพ์แล้วจะมีขอบขาว');
      box.innerHTML = first + html;
    };
    im.onerror = function () { box.innerHTML = li(false, 'ไม่พบไฟล์ img/' + esc(ce.bg) + ' — ตรวจชื่อไฟล์ หรืออัปโหลดไฟล์ขึ้นเว็บก่อน') + html; };
    im.src = 'img/' + ce.bg;
  }

  function certPreview(fresh) {
    var seq = ++cpSeq;
    $('cpWait').hidden = false;
    $('cpErr').hidden = true;
    loadCfg(fresh).then(function (c) {
      if (seq !== cpSeq) return null;
      certInfo(c.ce || {});
      return OHCert.render(c, sample(), { guide: $('cpGuide').checked });
    }).then(function (blob) {
      if (!blob || seq !== cpSeq) return;
      if (cpUrl) URL.revokeObjectURL(cpUrl);
      cpUrl = URL.createObjectURL(blob);
      $('cpImg').src = cpUrl;
      $('cpImg').hidden = false;
      $('cpWait').hidden = true;
    }, function (e) {
      if (seq !== cpSeq) return;
      $('cpWait').hidden = true;
      $('cpImg').hidden = true;
      $('cpErr').textContent = 'วาดตัวอย่างไม่สำเร็จ: ' + ((e && e.message) || 'เชื่อมต่อไม่ได้');
      $('cpErr').hidden = false;
    });
  }

  $('cpForm').addEventListener('submit', function (ev) { ev.preventDefault(); certPreview(false); });
  $('cpChips').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-cp]');
    if (!b) return;
    $('cpName').value = b.getAttribute('data-cp');
    certPreview(false);
  });
  $('cpGuide').addEventListener('change', function () { certPreview(false); });
  $('cpReload').onclick = function () { certPreview(true); };
  // พิมพ์ทดลอง = วาดใหม่แบบไม่มีเส้นประ (หน้าตาเดียวกับที่ผู้ร่วมงานได้จริง)
  $('cpPrint').onclick = function () {
    var b = $('cpPrint');
    b.disabled = true;
    loadCfg(false).then(function (c) { return OHCert.render(c, sample(), {}); }).then(function (blob) {
      b.disabled = false;
      OHCert.print(URL.createObjectURL(blob));
    }, function (e) {
      b.disabled = false;
      OH.toast((e && e.message) || 'พิมพ์ไม่สำเร็จ', 'bad', 4000);
    });
  };
})();
