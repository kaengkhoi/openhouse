/* ค้นหาเกียรติบัตรภายหลัง (cert.html) — เปิดจากเครื่องไหนก็ได้ ไม่ต้องมีพาสปอร์ตในเครื่อง
 * ชื่อ + นามสกุลต้องตรงกับตอนลงทะเบียน (ระบบไม่ค้นบางส่วน) → ครบเงื่อนไข = วาดเกียรติบัตรในเครื่อง → บันทึกรูป / พิมพ์ A4 แนวนอน
 * ผ่านฐานครบแต่ยังไม่ทำแบบประเมิน = ปุ่มเปิดพาสปอร์ตไปทำ · ยังไม่ครบเกณฑ์ = บอกความคืบหน้า
 * ชื่อที่ลงทะเบียนไว้ในเครื่องนี้ (หน้าพาสปอร์ต) ขึ้นเป็นปุ่ม กดแล้วค้นให้ทันที */
(function () {
  'use strict';
  var $ = OH.$, esc = OH.esc;
  var CFG_KEY = 'oh.cfg', PASS_KEY = 'oh.v1';
  var cfg = OH.load(CFG_KEY, null);
  var rows = [], busy = false, drawSeq = 0;

  function show(v) { ['vLoad', 'vMsg', 'vFind'].forEach(function (k) { $(k).hidden = k !== v; }); }

  function msg(ico, title, text, btns) {
    $('msgIco').textContent = ico;
    $('msgTitle').textContent = title;
    $('msgText').textContent = text || '';
    var box = $('msgBtns');
    box.innerHTML = '';
    (btns || []).forEach(function (b) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'btn ' + (b.cls || 'primary');
      el.textContent = b.t;
      el.onclick = b.fn;
      box.appendChild(el);
    });
    show('vMsg');
  }

  function setCfg(c) {
    if (c) { cfg = c; OH.save(CFG_KEY, cfg); }
    if (!cfg) return;
    $('evName').textContent = cfg.ev || 'Open House';
    document.title = 'ค้นหาเกียรติบัตร · ' + (cfg.ev || 'Open House');
  }

  function closed() {
    msg('⏳', 'ยังไม่เปิดรับเกียรติบัตร', 'กลับมาค้นหาอีกครั้งภายหลัง', [
      { t: '← หน้าพาสปอร์ต', cls: 'ghost', fn: function () { location.href = './'; } }
    ]);
  }

  function ready() {
    if (!cfg) return;
    if (!cfg.cert) { closed(); return; }
    if ($('vFind').hidden) { show('vFind'); renderMine(); }
  }

  function start() {
    if (OH.notReady()) return;
    setCfg(null);
    if (cfg) ready(); else show('vLoad');
    OH.api({ a: 'boot', cv: cfg ? cfg.v : '' }).then(function (res) {
      if (!res || !res.ok) throw new Error('boot');
      if (res.cfg) setCfg(res.cfg);
      if (cfg && !cfg.cert) { closed(); return; }
      ready();
    }, function () {
      if (!cfg) {
        msg('📶', 'เชื่อมต่อไม่ได้', 'ตรวจอินเทอร์เน็ต (Wi-Fi / เน็ตมือถือ) แล้วลองใหม่', [
          { t: 'ลองใหม่', fn: function () { show('vLoad'); start(); } }
        ]);
      }
    });
  }

  // ======================================================================
  // ชื่อที่ลงทะเบียนไว้ในเครื่องนี้
  // ======================================================================
  function renderMine() {
    var st = OH.load(PASS_KEY, null);
    var list = (st && Array.isArray(st.list) ? st.list : []).filter(function (e) { return e && e.f && e.l; });
    $('mineBox').hidden = !list.length;
    $('mine').innerHTML = list.map(function (e, i) {
      return '<button type="button" class="chip" data-i="' + i + '">' + esc(fullName(e)) + '</button>';
    }).join('');
    $('mine').onclick = function (ev) {
      var b = ev.target.closest('[data-i]');
      if (!b) return;
      var e = list[Number(b.getAttribute('data-i'))];
      $('fFirst').value = e.f;
      $('fLast').value = e.l;
      search();
    };
  }

  // ======================================================================
  // ค้นหา
  // ======================================================================
  function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function fullName(r) { return ((r.p || '') + (r.f || '') + ' ' + (r.l || '')).trim(); }

  function readNames() {
    var f = clean($('fFirst').value), l = clean($('fLast').value);
    f = f.replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง)\s+/, '').replace(/^(ด\.ช\.|ด\.ญ\.|น\.ส\.)\s*/, '');
    if (!l && f.indexOf(' ') > 0) {           // พิมพ์ชื่อ-นามสกุลรวมไว้ช่องแรก
      l = f.slice(f.indexOf(' ') + 1);
      f = f.slice(0, f.indexOf(' '));
      $('fFirst').value = f;
      $('fLast').value = l;
    }
    return { f: f, l: l };
  }

  function findErr(t) { $('findErr').textContent = t; $('findErr').hidden = !t; }

  function search() {
    if (busy) return;
    var n = readNames();
    findErr('');
    $('fFirst').classList.toggle('bad-field', !n.f);
    $('fLast').classList.toggle('bad-field', !n.l);
    if (!n.f || !n.l) { findErr('กรุณากรอกทั้งชื่อและนามสกุล'); return; }
    busy = true;
    var btn = $('findBtn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spin sm"></span> กำลังค้นหา…';
    clearResult();
    function done() { busy = false; btn.disabled = false; btn.textContent = '🔎 ค้นหา'; }
    OH.api({ a: 'find', f: n.f, l: n.l, cv: cfg ? cfg.v : '' }).then(function (res) {
      done();
      if (res.cfg) setCfg(res.cfg);
      if (!res.ok) {
        if (res.err === 'closed') { closed(); return; }
        findErr(res.msg || 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง');
        return;
      }
      rows = res.rows || [];
      renderRows(n);
    }, function () {
      done();
      findErr('เชื่อมต่อไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่');
    });
  }

  function clearResult() {
    rows = [];
    $('res').innerHTML = '';
    hideCert();
  }

  function badge(r) {
    if (r.ok) return '<span class="badge ok">🏅 พร้อมรับ</span>';
    if (r.id) return '<span class="badge sv">📝 ขาดแบบประเมิน</span>';
    return '<span class="badge">ผ่าน ' + Math.min(r.pass, r.need) + '/' + r.need + ' ฐาน</span>';
  }

  function renderRows(n) {
    var box = $('res');
    if (!rows.length) {
      box.innerHTML = '<div class="card center"><div class="big-ico">🔍</div><h3>ไม่พบ "' + esc(n.f + ' ' + n.l) + '"</h3>' +
        '<p class="muted sm">ตรวจตัวสะกดให้ตรงกับตอนลงทะเบียน (ไม่ต้องใส่คำนำหน้า)<br>' +
        'ใช้บัตร QR กระดาษ: สแกน QR บนบัตรด้วยกล้องมือถือแทน<br>ยังไม่พบ ติดต่อโรงเรียนแก่งคอย</p></div>';
      return;
    }
    if (rows.length === 1) { box.innerHTML = '<div id="detail"></div>'; pick(0); return; }
    box.innerHTML = '<div class="card"><h3>พบ ' + rows.length + ' คนชื่อนี้ — เลือกของคุณ</h3><div class="rows" id="pickList">' +
      rows.map(function (r, i) {
        return '<div class="r" data-i="' + i + '" role="button" tabindex="0"><div class="m"><b>' + esc(fullName(r)) + '</b><small>' +
          esc([r.sc, r.lv].filter(Boolean).join(' · ')) + '</small></div>' + badge(r) + '</div>';
      }).join('') + '</div></div><div id="detail"></div>';
    $('pickList').onclick = function (ev) {
      var x = ev.target.closest('[data-i]');
      if (x) pick(Number(x.getAttribute('data-i')));
    };
    $('pickList').onkeydown = function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var x = ev.target.closest('[data-i]');
      if (x) { ev.preventDefault(); pick(Number(x.getAttribute('data-i'))); }
    };
  }

  function pick(i) {
    var r = rows[i];
    if (!r) return;
    Array.prototype.forEach.call(document.querySelectorAll('#pickList .r'), function (x) {
      x.classList.toggle('on', Number(x.getAttribute('data-i')) === i);
    });
    if (r.ok) { $('detail').innerHTML = ''; drawCert(r); return; }
    hideCert();
    $('detail').innerHTML = statusCard(r);
  }

  /** ยังรับไม่ได้: บอกว่าขาดอะไร · ผ่านฐานครบแล้ว = ปุ่มเปิดพาสปอร์ตไปทำแบบประเมิน (แล้วรับเกียรติบัตรในหน้านั้น) */
  function statusCard(r) {
    var need = r.need, pass = Math.min(r.pass, need), total = (cfg && cfg.st) ? cfg.st.length : need;
    var html = '<div class="card center"><div class="big-ico">' + (r.id ? '📝' : '⏳') + '</div><h3>' + esc(fullName(r)) + '</h3>' +
      (r.sc ? '<p class="muted sm">' + esc(r.sc) + '</p>' : '') +
      '<ul class="stat"><li>' + (r.pass >= need ? '✅' : '⬜') + ' ผ่านฐาน ' + pass + '/' + need +
      (need < total ? ' <small class="muted">(เกณฑ์ ' + need + ' จาก ' + total + ' ฐาน)</small>' : '') + '</li>' +
      '<li>' + (r.sv ? '✅ ทำแบบประเมินแล้ว' : '⬜ ยังไม่ได้ทำแบบประเมิน') + '</li></ul>';
    if (r.id) {
      html += '<p class="sm">ผ่านฐานครบแล้ว เหลือทำแบบประเมิน แล้วรับเกียรติบัตรได้ทันที</p>' +
        '<a class="btn gold block big" href="' + esc(OH.passUrl(r.id)) + '">📝 ทำแบบประเมิน รับเกียรติบัตร</a>';
    } else {
      html += '<p class="muted sm">ยังผ่านฐานไม่ครบเกณฑ์รับเกียรติบัตร · ถ้าคิดว่าข้อมูลไม่ถูกต้อง ติดต่อโรงเรียนแก่งคอย</p>';
    }
    return html + '</div>';
  }

  // ======================================================================
  // เกียรติบัตร
  // ======================================================================
  function hideCert() { drawSeq++; $('certCard').hidden = true; }

  function drawCert(r) {
    var seq = ++drawSeq;
    $('certCard').hidden = false;
    $('certName').textContent = '🏅 ' + fullName(r);
    $('certWait').hidden = false;
    $('certDone').hidden = true;
    $('certErr').hidden = true;
    $('certMsg').textContent = 'กำลังสร้างเกียรติบัตร…';
    OHCert.render(cfg, { p: r.p, f: r.f, l: r.l, sc: r.sc, lv: r.lv, id: r.id }).then(function (blob) {
      if (seq !== drawSeq) return;
      OHCert.show(blob, r);
      $('certWait').hidden = true;
      $('certDone').hidden = false;
      // เลื่อนลงไปที่เกียรติบัตรเมื่อรูปขึ้นแล้ว (ก่อนรูปโหลด หน้ายังสั้นเกินจะเลื่อน)
      var im = $('certImg'), moved = false;
      function scrollTo() {
        if (moved || seq !== drawSeq) return;
        moved = true;
        if ($('certCard').scrollIntoView) $('certCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      im.addEventListener('load', scrollTo, { once: true });
      if (im.complete && im.naturalWidth) scrollTo();
    }, function (err) {
      if (seq !== drawSeq) return;
      $('certWait').hidden = true;
      $('certErr').textContent = 'สร้างเกียรติบัตรไม่สำเร็จ: ' + ((err && err.message) || err);
      $('certErr').hidden = false;
    });
    // จดเวลารับเกียรติบัตรครั้งแรกในชีต (เหมือนกดรับจากพาสปอร์ต) — ไม่สำเร็จก็ไม่กระทบการแสดงผล
    OH.api({ a: 'cert', id: r.id }, { tries: 2 }).catch(function () { /* ignore */ });
  }

  $('findForm').addEventListener('submit', function (ev) { ev.preventDefault(); search(); });
  start();
})();
