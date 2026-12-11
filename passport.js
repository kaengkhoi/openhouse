/* Open House Passport — หน้าผู้ร่วมงาน: ลงทะเบียน → พาสปอร์ต (QR) → แบบประเมิน → เกียรติบัตร
 * - กดลงทะเบียนแล้วขึ้นพาสปอร์ตทันที (สุ่มรหัสในเครื่อง) แล้วค่อยส่งข้อมูลเบื้องหลัง เน็ตหลุดก็ส่งใหม่เอง
 * - ไม่ดึงข้อมูลเองเป็นรอบ ๆ: อัปเดตเมื่อเปิดหน้า / ปิด QR ที่ขยาย / สลับกลับมาหน้านี้ / กดปุ่มอัปเดต
 * - 1 เครื่องเก็บได้หลายคน (ผู้ปกครองลงให้ลูกหลายคน) · เปิดลิงก์พาสปอร์ตของคนอื่น = ดูอย่างเดียว (แก้ชื่อไม่ได้)
 * - บัตร QR กระดาษที่ยังไม่มีชื่อ: สแกนด้วยมือถือแล้วกรอกชื่อ = ใช้มือถือแทนบัตรได้ (บัตรเดิมยังใช้ได้)
 */
(function () {
  'use strict';
  var $ = OH.$, esc = OH.esc;
  var KEY = 'oh.v1', CFG_KEY = 'oh.cfg', DRAFT = 'oh.draft.';
  var Q_HEAD = 'หัวข้อ', Q_LIKERT = 'ระดับ 5', Q_CHOICE = 'เลือก 1', Q_MULTI = 'เลือกหลายข้อ';
  var LIKERT = ['', 'น้อยที่สุด', 'น้อย', 'ปานกลาง', 'มาก', 'มากที่สุด'];
  var PREFIXES = ['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว', 'นาง'];
  var VIEWS = ['vLoad', 'vMsg', 'vReg', 'vPass', 'vSurvey', 'vCert'];

  var store = OH.load(KEY, null);
  if (!store || !Array.isArray(store.list)) store = { cur: '', list: [] };
  var cfg = OH.load(CFG_KEY, null);
  var view = '';
  var form = { mode: 'new', id: '', me: null };
  var sel = { p: '', lv: '' };
  var flags = { sync: 0, ref: 0, qrAt: 0 };
  var syncTimer = null, syncDelay = 3000, bootTimer = null;
  var certUrl = '';

  // ======================================================================
  // ข้อมูลในเครื่อง
  // ======================================================================
  function save() { OH.save(KEY, store); }
  function find(id) {
    for (var i = 0; i < store.list.length; i++) if (store.list[i].id === id) return store.list[i];
    return null;
  }
  function cur() { return find(store.cur); }
  function removeEntry(id) { store.list = store.list.filter(function (e) { return e.id !== id; }); }
  function nameOf(e) { return ((e.p || '') + (e.f || '') + ' ' + (e.l || '')).trim(); }
  function hashId() {
    var h = location.hash.replace(/^#/, '');
    try { h = decodeURIComponent(h); } catch (x) { /* ignore */ }
    return OH.norm(h);
  }
  function setHash(id) {
    try { history.replaceState(history.state, '', location.pathname + location.search + (id ? '#' + id : '')); } catch (x) { /* ignore */ }
  }
  /** ข้อมูลจากระบบ (me) → เครื่อง · ชื่อในเครื่องที่ยังไม่ได้ส่ง (sync = 0) ไม่ถูกทับ */
  function setMe(e, me) {
    if (!e || !me) return;
    e.me = me;
    e.t = Date.now();
    if (me.has && (e.sync || !e.tok)) { e.p = me.p; e.f = me.f; e.l = me.l; e.sc = me.sc; e.lv = me.lv; }
  }
  function passOf(e) {
    var st = (e.me && e.me.st) || {}, n = 0;
    if (cfg) cfg.st.forEach(function (s) { if (st[s.c]) n++; });
    return n;
  }

  // ======================================================================
  // หน้าจอ
  // ======================================================================
  function show(v) {
    var changed = view !== v;
    view = v;
    VIEWS.forEach(function (k) { $(k).hidden = k !== v; });
    renderPeople();
    if (changed) window.scrollTo(0, 0);
  }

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

  function applyCfg() {
    if (!cfg) return;
    $('evName').textContent = cfg.ev || 'Open House';
    document.title = (cfg.ev || 'Open House') + ' · พาสปอร์ต';
  }

  function renderPeople() {
    var box = $('people');
    if (view !== 'vPass' || store.list.length < 2) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = store.list.map(function (e) {
      return '<button type="button" class="chip' + (e.id === store.cur ? ' on' : '') + '" data-id="' + e.id + '">' +
        (e.tok ? '' : '👁 ') + esc(e.f || OH.fmt(e.id)) + '</button>';
    }).join('');
  }

  function select(id) {
    if (!find(id)) return;
    store.cur = id;
    save();
    setHash(id);
    showPass();
    refresh(true);
  }

  // ======================================================================
  // เริ่มต้น
  // ======================================================================
  function start() {
    if (OH.notReady()) return;
    var hid = hashId();
    if (hid && !find(hid)) { openForeign(hid); return; }
    if (hid) store.cur = hid;
    if (!find(store.cur)) store.cur = store.list.length ? store.list[store.list.length - 1].id : '';
    save();
    var e = cur();
    setHash(e ? e.id : '');
    if (cfg) {
      applyCfg();
      if (e) showPass(); else showReg('new');
    } else {
      show('vLoad');
      $('loadMsg').textContent = 'กำลังโหลด…';
    }
    boot(e, 0);
  }

  function bootCall(id) {
    return OH.api({ a: 'boot', id: id || '', cv: cfg ? cfg.v : '' }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.msg) || 'boot');
      if (res.cfg) { cfg = res.cfg; OH.save(CFG_KEY, cfg); }
      return res;
    });
  }

  function boot(e, attempt) {
    clearTimeout(bootTimer);
    bootCall(e ? e.id : '').then(function (res) {
      applyCfg();
      if (e) {
        if (res.me) { setMe(e, res.me); save(); }
        else if (res.nf && e.tok && e.sync) { e.sync = 0; save(); }
      }
      if (view === 'vLoad') { if (cur()) showPass(); else showReg('new'); }
      else if (view === 'vPass') renderPass();
      else if (view === 'vReg') renderChoices();
      syncNow();
    }, function () {
      if (view === 'vLoad') {
        msg('📶', 'เชื่อมต่อไม่ได้', 'ตรวจอินเทอร์เน็ต (Wi-Fi / เน็ตมือถือ) แล้วลองใหม่', [
          { t: 'ลองใหม่', fn: function () { show('vLoad'); boot(e, 0); } }
        ]);
      } else {
        bootTimer = setTimeout(function () { boot(e, attempt + 1); }, Math.min(30000, 3000 * Math.pow(2, attempt)));
      }
      syncNow();
    });
  }

  /** เปิดลิงก์/QR ของรหัสที่ไม่มีในเครื่อง: มีชื่อแล้ว = ดูอย่างเดียว · ยังไม่มีชื่อ (บัตรกระดาษ) = ให้ลงชื่อ */
  function openForeign(id) {
    show('vLoad');
    $('loadMsg').textContent = 'กำลังเปิดพาสปอร์ต ' + OH.fmt(id) + '…';
    bootCall(id).then(function (res) {
      applyCfg();
      if (res.me && res.me.has) {
        var e = { id: id, tok: '', sync: 1, add: Date.now() };
        setMe(e, res.me);
        store.list.push(e);
        store.cur = id;
        save();
        showPass();
        syncNow();
        return;
      }
      if (res.me) { form.me = res.me; showReg('claim', id); return; }
      var btns = [{ t: 'ลงทะเบียนใหม่', fn: function () { setHash(''); showReg('new'); } }];
      if (store.list.length) btns.push({ t: 'กลับพาสปอร์ตของฉัน', cls: 'ghost', fn: function () { select(store.list[store.list.length - 1].id); } });
      msg('🔍', 'ไม่พบพาสปอร์ต ' + OH.fmt(id), 'ลิงก์หรือ QR นี้ไม่มีในระบบ', btns);
    }, function () {
      msg('📶', 'เชื่อมต่อไม่ได้', 'ตรวจอินเทอร์เน็ตแล้วลองใหม่', [{ t: 'ลองใหม่', fn: function () { openForeign(id); } }]);
    });
  }

  // ======================================================================
  // ลงทะเบียน / แก้ชื่อ
  // ======================================================================
  function lastSchool() {
    for (var i = store.list.length - 1; i >= 0; i--) if (store.list[i].tok && store.list[i].sc) return store.list[i].sc;
    return '';
  }

  function renderChoices() {
    var pre = (cfg && cfg.pre && cfg.pre.length) ? cfg.pre : PREFIXES;
    $('fPre').innerHTML = pre.map(function (p) {
      return '<button type="button" class="chip" data-v="' + esc(p) + '">' + esc(p) + '</button>';
    }).join('');
    var lv = (cfg && cfg.lv) || [];
    $('levelBox').hidden = !lv.length;
    $('fLevel').innerHTML = lv.map(function (x) {
      return '<button type="button" class="chip" data-v="' + esc(x) + '">' + esc(x) + '</button>';
    }).join('');
    $('schoolList').innerHTML = ((cfg && cfg.sch) || []).map(function (s) { return '<option value="' + esc(s) + '">'; }).join('');
    $('pvText').textContent = (cfg && cfg.pv) || '';
    markChips();
  }

  function markChips() {
    [['fPre', sel.p], ['fLevel', sel.lv]].forEach(function (x) {
      Array.prototype.forEach.call($(x[0]).querySelectorAll('.chip'), function (b) {
        b.classList.toggle('on', b.getAttribute('data-v') === x[1]);
      });
    });
  }

  function showReg(mode, id) {
    var e = mode === 'edit' ? cur() : null;
    form.mode = mode;
    form.id = id || '';
    if (mode !== 'claim') form.me = null;
    if (cfg && !cfg.reg && mode !== 'edit') {
      var btns = store.list.length ? [{ t: 'กลับพาสปอร์ต', fn: function () { select(store.cur || store.list[0].id); } }] : [];
      msg('⛔', 'ปิดลงทะเบียนแล้ว', 'ติดต่อจุดช่วยเหลือของงาน', btns);
      return;
    }
    $('regTitle').textContent = mode === 'edit' ? 'แก้ไขชื่อ' : mode === 'claim' ? 'ลงชื่อบัตร ' + OH.fmt(id) : 'ลงทะเบียนเข้าร่วมงาน';
    $('regSub').textContent = mode === 'edit' ? 'ชื่อนี้จะขึ้นในเกียรติบัตร ตรวจตัวสะกดให้ถูกต้อง'
      : mode === 'claim' ? 'บัตร QR นี้ยังไม่มีชื่อ — กรอกแล้วใช้มือถือนี้แทนบัตรได้เลย (บัตรเดิมยังใช้ได้)'
        : 'กรอกครั้งเดียว ได้พาสปอร์ตสะสมฐานทันที';
    $('regBtn').textContent = mode === 'edit' ? 'บันทึก' : 'ลงทะเบียน รับพาสปอร์ต';
    $('regBtn').disabled = false;
    $('regCancel').hidden = !(mode === 'edit' || store.list.length);
    sel.p = e ? e.p : '';
    sel.lv = e ? e.lv : '';
    $('fFirst').value = e ? e.f : '';
    $('fLast').value = e ? e.l : '';
    $('fSchool').value = e ? e.sc : lastSchool();
    $('regErr').hidden = true;
    ['fPre', 'fFirst', 'fLast', 'fSchool', 'fLevel'].forEach(function (k) { $(k).classList.remove('bad-field'); });
    renderChoices();
    show('vReg');
  }

  function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim().replace(/^[=+@\s]+/, ''); }

  function readForm() {
    var first = clean($('fFirst').value), last = clean($('fLast').value);
    first = first.replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง)\s+/, '').replace(/^(ด\.ช\.|ด\.ญ\.|น\.ส\.)\s*/, '');
    if (!last && first.indexOf(' ') > 0) {
      last = first.slice(first.indexOf(' ') + 1);
      first = first.slice(0, first.indexOf(' '));
      $('fFirst').value = first;
      $('fLast').value = last;
    }
    var v = { p: sel.p, f: first, l: last, sc: clean($('fSchool').value), lv: sel.lv };
    var bad = [];
    if (!v.p) bad.push(['fPre', 'เลือกคำนำหน้า']);
    if (!v.f) bad.push(['fFirst', 'กรอกชื่อ']);
    if (!v.l) bad.push(['fLast', 'กรอกนามสกุล']);
    if (v.sc.length < 2) bad.push(['fSchool', 'กรอกโรงเรียน']);
    var lv = (cfg && cfg.lv) || [];
    if (lv.length && lv.indexOf(v.lv) < 0) bad.push(['fLevel', 'เลือกระดับชั้น']);
    ['fPre', 'fFirst', 'fLast', 'fSchool', 'fLevel'].forEach(function (k) { $(k).classList.remove('bad-field'); });
    if (bad.length) {
      bad.forEach(function (b) { $(b[0]).classList.add('bad-field'); });
      regErr('กรุณา' + bad.map(function (b) { return b[1]; }).join(' · '));
      return null;
    }
    $('regErr').hidden = true;
    return v;
  }

  function regErr(t) { $('regErr').textContent = t; $('regErr').hidden = false; }

  function submitReg(ev) {
    ev.preventDefault();
    var v = readForm();
    if (!v) return;
    if (form.mode === 'edit') { saveEdit(v); return; }
    var e = form.mode === 'claim' ? { id: form.id, tok: OH.newTok(), card: 1 } : { id: OH.newId(), tok: OH.newTok() };
    e.p = v.p; e.f = v.f; e.l = v.l; e.sc = v.sc; e.lv = v.lv;
    e.sync = 0; e.me = form.mode === 'claim' ? form.me : null; e.t = e.me ? Date.now() : 0; e.add = Date.now();
    removeEntry(e.id);
    store.list.push(e);
    store.cur = e.id;
    save();
    setHash(e.id);
    showPass();
    OH.toast('ลงทะเบียนเรียบร้อย 🎉 นี่คือพาสปอร์ตของคุณ', 'ok', 3500);
    syncNow();
  }

  function saveEdit(v) {
    var e = cur();
    if (!e || !e.tok) return;
    if (!e.sync) {
      e.p = v.p; e.f = v.f; e.l = v.l; e.sc = v.sc; e.lv = v.lv; e.err = '';
      save(); showPass(); syncNow();
      return;
    }
    $('regBtn').disabled = true;
    $('regBtn').innerHTML = '<span class="spin sm"></span> กำลังบันทึก…';
    OH.api({ a: 'reg', id: e.id, tok: e.tok, p: v.p, f: v.f, l: v.l, sc: v.sc, lv: v.lv }).then(function (res) {
      $('regBtn').disabled = false;
      $('regBtn').textContent = 'บันทึก';
      if (res.ok) {
        e.p = v.p; e.f = v.f; e.l = v.l; e.sc = v.sc; e.lv = v.lv;
        setMe(e, res.me); save(); showPass();
        OH.toast('บันทึกชื่อแล้ว', 'ok');
        return;
      }
      if (res.err === 'notfound') {
        e.p = v.p; e.f = v.f; e.l = v.l; e.sc = v.sc; e.lv = v.lv; e.sync = 0;
        save(); showPass(); syncNow();
        return;
      }
      regErr(res.msg || 'บันทึกไม่สำเร็จ');
    }, function () {
      $('regBtn').disabled = false;
      $('regBtn').textContent = 'บันทึก';
      regErr('ส่งข้อมูลไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วกดบันทึกอีกครั้ง');
    });
  }

  // ======================================================================
  // ส่งข้อมูลลงทะเบียนเบื้องหลัง
  // ======================================================================
  function syncNow() {
    clearTimeout(syncTimer);
    if (flags.sync) return;
    var e = null;
    for (var i = 0; i < store.list.length; i++) {
      var x = store.list[i];
      if (x.tok && !x.sync && !x.hold) { e = x; break; }
    }
    if (!e) return;
    flags.sync = 1;
    OH.api({ a: 'reg', 'new': 1, id: e.id, tok: e.tok, p: e.p, f: e.f, l: e.l, sc: e.sc, lv: e.lv }).then(function (res) {
      flags.sync = 0;
      if (res.ok) {
        e.sync = 1; e.err = '';
        setMe(e, res.me);
        save();
        syncDelay = 3000;
        if (e.id === store.cur && view === 'vPass') renderPass();
        syncNow();
        return;
      }
      if (res.err === 'taken') {
        if (e.card) {
          e.tok = ''; e.sync = 1; e.err = '';
          save();
          OH.toast('บัตรนี้มีผู้ลงชื่อแล้ว — แสดงแบบดูอย่างเดียว', 'bad', 5000);
          if (e.id === store.cur) { showPass(); refresh(true); }
        } else {
          var old = e.id;
          e.id = OH.newId();
          if (store.cur === old) { store.cur = e.id; setHash(e.id); }
          save();
          if (view === 'vPass') renderPass();
        }
        syncNow();
        return;
      }
      e.err = res.msg || 'ส่งข้อมูลไม่สำเร็จ';
      if (res.err === 'bad' || res.err === 'closed') e.hold = 1;   // รอแก้ข้อมูล / ไม่ส่งซ้ำ
      save();
      if (e.id === store.cur && view === 'vPass') renderPass();
      if (!e.hold) later();
    }, function () {
      flags.sync = 0;
      if (view === 'vPass') renderSync();
      later();
    });
  }

  function later() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, syncDelay);
    syncDelay = Math.min(syncDelay * 2, 60000);
  }

  // ======================================================================
  // พาสปอร์ต
  // ======================================================================
  function showPass(fresh) {
    if (!cur() || !cfg) return;
    show('vPass');
    renderPass(fresh);
  }

  function renderSync() {
    var e = cur(), el = $('syncNote');
    if (!e) return;
    if (e.tok && !e.sync) {
      el.hidden = false;
      el.innerHTML = e.err
        ? '⚠️ ' + esc(e.err) + (e.hold ? ' — กด ✏️ แก้ชื่อ แล้วบันทึกอีกครั้ง' : ' — กำลังลองใหม่…')
        : '<span class="spin sm"></span> กำลังส่งข้อมูลลงทะเบียน… (ให้ครูสแกน QR ได้เลย)';
    } else el.hidden = true;
  }

  function renderPass(fresh) {
    var e = cur();
    if (!e || !cfg) return;
    var me = e.me || { st: {} }, stMap = me.st || {};
    $('pName').textContent = nameOf(e) || 'ยังไม่มีชื่อ';
    $('pSchool').textContent = [e.sc, e.lv].filter(Boolean).join(' · ');
    var tag = $('pTag');
    tag.hidden = !!e.tok;
    tag.className = 'tag warn';
    tag.textContent = 'ดูอย่างเดียว';
    if ($('qrBox').getAttribute('data-id') !== e.id) {
      $('qrBox').innerHTML = OH.qrSvg(OH.passUrl(e.id));
      $('qrBox').setAttribute('data-id', e.id);
    }
    $('qrCode').textContent = OH.fmt(e.id);
    renderSync();

    var total = cfg.st.length, need = cfg.need, pass = passOf(e);
    $('progText').textContent = 'ผ่านแล้ว ' + pass + ' / ' + total + ' ฐาน';
    $('progBar').style.width = (total ? Math.min(100, pass / total * 100) : 0) + '%';
    $('progBarBox').classList.toggle('full', pass >= need);
    var mark = $('progMark');
    mark.hidden = !(need < total);
    if (need < total) mark.style.left = 'calc(' + (need / total * 100) + '% - 1.5px)';
    $('progNote').textContent = need < total
      ? 'เส้นสีทอง = ผ่าน ' + need + ' ฐาน ครบเกณฑ์รับเกียรติบัตร'
      : 'ผ่านครบทุกฐาน = ครบเกณฑ์รับเกียรติบัตร';

    $('stamps').innerHTML = cfg.st.map(function (s, i) {
      var t = stMap[s.c];
      return '<div class="stamp' + (t ? ' done' : '') + (fresh && fresh[s.c] ? ' new' : '') + '">' +
        '<div class="no">' + (i + 1) + '</div>' +
        '<div class="tx"><b>' + esc(s.n) + '</b>' +
        (s.loc ? '<small>📍 ' + esc(s.loc) + '</small>' : '') +
        (s.d ? '<small style="display:block">' + esc(s.d) + '</small>' : '') + '</div>' +
        '<div class="mk">' + (t ? '<span><big>✓</big>' + esc(t) + '</span>' : 'ยังไม่<br>ผ่าน') + '</div></div>';
    }).join('');
    $('lastUpd').textContent = e.t ? 'อัปเดตล่าสุด ' + OH.hm(e.t) + ' น.' : '';
    renderGoal(e, pass);
    $('editBtn').hidden = !e.tok;
    $('forgetBtn').hidden = !!e.tok;
    renderPeople();
  }

  /** การ์ดเกียรติบัตร: 2 เงื่อนไข — (1) ทำแบบประเมิน ทำได้ตั้งแต่ลงทะเบียน (2) ผ่านครบเกณฑ์ → ครบทั้งคู่ = รับเกียรติบัตร */
  function renderGoal(e, pass) {
    var g = $('goal'), me = e.me || {}, need = cfg.need, total = cfg.st.length;
    var sv = !!me.sv, ok = pass >= need, cls, html;
    var steps = '<ol class="steps">' +
      '<li' + (sv ? ' class="ok"' : '') + '><i>' + (sv ? '✓' : '1') + '</i><span>ทำแบบประเมิน</span><small>' + (sv ? 'ทำแล้ว' : 'ทำได้เลย') + '</small></li>' +
      '<li' + (ok ? ' class="ok"' : '') + '><i>' + (ok ? '✓' : '2') + '</i><span>' + (need < total ? 'ผ่านอย่างน้อย ' + need + ' ฐาน' : 'ผ่านครบทุกฐาน') +
      '</span><small>' + Math.min(pass, need) + '/' + need + '</small></li></ol>';
    var head = '<h3>🏅 เกียรติบัตรออนไลน์</h3><p class="muted sm">ทำให้ครบ 2 ข้อ แล้วรับเกียรติบัตรได้ทันที</p>';
    if (!cfg.cert) {
      cls = 'lock';
      html = head + steps + '<p class="muted sm">ตอนนี้ยังไม่เปิดรับแบบประเมิน/เกียรติบัตร กลับมาเปิดลิงก์นี้อีกครั้งภายหลัง</p>';
    } else if (sv && ok) {
      cls = 'done';
      html = '<div class="gi">🏅</div><h3>พร้อมรับเกียรติบัตรแล้ว!</h3><p class="muted sm">ทำแบบประเมินและผ่านครบเกณฑ์แล้ว รับได้ทุกเมื่อ</p>' +
        '<button class="btn gold block big" type="button" data-act="cert">🏅 รับเกียรติบัตร</button>';
    } else if (sv) {
      cls = 'lock';
      html = head + steps + '<p class="muted sm">ผ่านอีก <b>' + (need - pass) + '</b> ฐาน รับเกียรติบัตรได้ทันที</p>';
    } else if (e.tok && !e.sync) {
      cls = 'ready';
      html = head + steps + '<p class="muted sm">⏳ รอส่งข้อมูลลงทะเบียนให้เสร็จก่อน แล้วทำแบบประเมินได้เลย</p>';
    } else {
      cls = 'ready';
      html = head + steps + '<button class="btn gold block big" type="button" data-act="survey">📝 ทำแบบประเมิน</button>';
    }
    g.className = 'card goal ' + cls;
    g.innerHTML = html;
  }

  function refresh(quiet) {
    var e = cur();
    if (!e) return;
    if (e.tok && !e.sync) { if (!e.hold) syncNow(); return; }
    if (flags.ref) return;
    flags.ref = 1;
    var btn = $('refreshBtn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spin sm"></span>';
    OH.api({ a: 'status', id: e.id }).then(function (res) {
      flags.ref = 0;
      btn.disabled = false;
      btn.textContent = '↻ อัปเดต';
      if (res.ok) {
        var old = e.me;
        setMe(e, res.me);
        save();
        if (res.cv && cfg && res.cv !== cfg.v) reloadCfg();
        var fresh = newStations(old, res.me);
        if (e.id === store.cur && view === 'vPass') renderPass(fresh);
        celebrate(old, res.me, fresh);
        return;
      }
      if (res.err === 'notfound') {
        if (e.tok) { e.sync = 0; e.hold = 0; save(); syncNow(); renderSync(); }
        else if (!quiet) OH.toast('ไม่พบรหัสนี้ในระบบ', 'bad');
        return;
      }
      if (!quiet) OH.toast(res.msg || 'อัปเดตไม่สำเร็จ', 'bad');
    }, function () {
      flags.ref = 0;
      btn.disabled = false;
      btn.textContent = '↻ อัปเดต';
      if (!quiet) OH.toast('ยังเชื่อมต่อไม่ได้ — แสดงข้อมูลล่าสุดในเครื่อง', 'bad');
    });
  }

  function reloadCfg() {
    bootCall('').then(function () {
      applyCfg();
      if (view === 'vPass') renderPass();
    }, function () { /* ใช้ค่าเดิมไปก่อน */ });
  }

  function newStations(old, me) {
    var out = {}, o = (old && old.st) || {};
    Object.keys((me && me.st) || {}).forEach(function (c) { if (!o[c]) out[c] = 1; });
    return out;
  }

  function celebrate(old, me, fresh) {
    if (!old || !me || !cfg) return;
    var names = cfg.st.filter(function (s) { return fresh[s.c]; }).map(function (s) { return s.n; });
    if (!names.length) return;
    if ((old.pass || 0) < cfg.need && me.pass >= cfg.need && cfg.cert) OH.toast(me.sv ? '🎉 ครบเกณฑ์แล้ว! รับเกียรติบัตรได้เลย' : '🎉 ครบเกณฑ์แล้ว! ทำแบบประเมินเพื่อรับเกียรติบัตร', 'gold', 5000);
    else OH.toast('✅ ผ่าน ' + names.join(', ') + ' แล้ว', 'ok', 3500);
  }

  // ======================================================================
  // แบบประเมิน
  // ======================================================================
  function qByKey(k) {
    for (var i = 0; i < cfg.q.length; i++) if (cfg.q[i].k === k) return cfg.q[i];
    return null;
  }

  function openSurvey() {
    var e = cur();
    if (!e || !cfg) return;
    var draft = OH.load(DRAFT + e.id, {}) || {};
    var n = 0;
    $('qList').innerHTML = cfg.q.map(function (q) {
      if (q.t === Q_HEAD) return '<div class="q-h">' + esc(q.q) + '</div>';
      n++;
      var d = draft[q.k], body;
      var head = '<div class="qt">' + n + '. ' + esc(q.q) + (q.r ? '<span class="req">*</span>' : ' <small class="muted">(ไม่บังคับ)</small>') + '</div>';
      if (q.t === Q_LIKERT) {
        body = '<div class="lk">' + [5, 4, 3, 2, 1].map(function (x) {
          return '<button type="button" data-v="' + x + '"' + (String(d) === String(x) ? ' class="on"' : '') + '><b>' + x + '</b><small>' + LIKERT[x] + '</small></button>';
        }).join('') + '</div>';
      } else if (q.t === Q_CHOICE || q.t === Q_MULTI) {
        var multi = q.t === Q_MULTI;
        body = q.o.map(function (o) {
          var on = multi ? (Array.isArray(d) && d.indexOf(o) >= 0) : d === o;
          return '<label class="opt' + (on ? ' on' : '') + '"><input type="' + (multi ? 'checkbox' : 'radio') + '" name="q_' + esc(q.k) +
            '" value="' + esc(o) + '"' + (on ? ' checked' : '') + '>' + esc(o) + '</label>';
        }).join('');
      } else {
        body = '<textarea maxlength="500" placeholder="พิมพ์คำตอบ">' + esc(typeof d === 'string' ? d : '') + '</textarea>';
      }
      return '<div class="q" data-k="' + esc(q.k) + '" data-t="' + esc(q.t) + '">' + head + body + '</div>';
    }).join('') || '<p class="muted">ยังไม่มีคำถาม — กดส่งได้เลย</p>';
    $('svErr').hidden = true;
    $('svSend').disabled = false;
    $('svSend').textContent = svLabel();
    show('vSurvey');
    pushState('survey');
  }

  /** ยังไม่ครบเกณฑ์ = ส่งแบบประเมินอย่างเดียว · ครบแล้ว = ส่งแล้วไปหน้าเกียรติบัตรต่อเลย */
  function svLabel() {
    var e = cur();
    return e && cfg && passOf(e) >= cfg.need ? 'ส่งแบบประเมิน รับเกียรติบัตร' : 'ส่งแบบประเมิน';
  }

  function collect() {
    var ans = {}, miss = null;
    Array.prototype.forEach.call($('qList').querySelectorAll('.q'), function (el) {
      var k = el.getAttribute('data-k'), t = el.getAttribute('data-t'), v;
      if (t === Q_LIKERT) { var b = el.querySelector('.lk .on'); v = b ? Number(b.getAttribute('data-v')) : ''; }
      else if (t === Q_MULTI) v = Array.prototype.map.call(el.querySelectorAll('input:checked'), function (i) { return i.value; });
      else if (t === Q_CHOICE) { var c = el.querySelector('input:checked'); v = c ? c.value : ''; }
      else v = el.querySelector('textarea').value.trim();
      ans[k] = v;
      var q = qByKey(k), empty = Array.isArray(v) ? !v.length : v === '';
      var bad = !!(q && q.r && empty);
      el.classList.toggle('miss', bad);
      if (bad && !miss) miss = el;
    });
    return { ans: ans, miss: miss };
  }

  function saveDraft() {
    var e = cur();
    if (e) OH.save(DRAFT + e.id, collect().ans);
    Array.prototype.forEach.call($('qList').querySelectorAll('.q.miss'), function (el) { el.classList.remove('miss'); });
  }

  function sendSurvey() {
    var r = collect(), e = cur();
    if (!e) return;
    if (r.miss) {
      svErr('ยังตอบไม่ครบ — ข้อที่มีเครื่องหมาย * ต้องตอบ');
      r.miss.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    OH.save(DRAFT + e.id, r.ans);
    $('svSend').disabled = true;
    $('svSend').innerHTML = '<span class="spin sm"></span> กำลังส่ง…';
    OH.api({ a: 'survey', id: e.id, ans: r.ans }).then(function (res) {
      $('svSend').disabled = false;
      $('svSend').textContent = svLabel();
      if (res.ok) {
        setMe(e, res.me);
        save();
        try { localStorage.removeItem(DRAFT + e.id); } catch (x) { /* ignore */ }
        if (passOf(e) >= cfg.need) { openCert(true); return; }
        goBack();
        OH.toast('📝 ส่งแบบประเมินแล้ว ขอบคุณ! ผ่านอีก ' + (cfg.need - passOf(e)) + ' ฐาน รับเกียรติบัตรได้ทันที', 'ok', 6000);
        return;
      }
      if (res.me) { setMe(e, res.me); save(); }
      svErr(res.msg || 'ส่งไม่สำเร็จ');
    }, function () {
      $('svSend').disabled = false;
      $('svSend').textContent = svLabel();
      svErr('ส่งไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วกดส่งอีกครั้ง (คำตอบยังอยู่ครบ)');
    });
  }

  function svErr(t) { $('svErr').textContent = t; $('svErr').hidden = false; }

  // ======================================================================
  // เกียรติบัตร
  // ======================================================================
  function openCert(fromSurvey) {
    var e = cur();
    if (!e) return;
    $('certWait').hidden = false;
    $('certDone').hidden = true;
    $('certErr').hidden = true;
    $('certMsg').textContent = 'กำลังตรวจสิทธิ์…';
    show('vCert');
    if (fromSurvey) replaceState('cert'); else pushState('cert');
    OH.api({ a: 'cert', id: e.id }).then(function (res) {
      if (res.ok) { setMe(e, res.me); save(); draw(e); return; }
      if (res.me) { setMe(e, res.me); save(); }
      certErr(res.err === 'notyet' ? 'ยังไม่ครบเงื่อนไข — ผ่านฐานให้ครบเกณฑ์และทำแบบประเมินก่อน' : (res.msg || 'รับเกียรติบัตรไม่สำเร็จ'));
    }, function () {
      if (e.me && e.me.sv) { draw(e); return; }   // ทำแบบประเมินแล้ว เน็ตหลุดก็วาดจากข้อมูลในเครื่องได้
      certErr('เชื่อมต่อไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่');
    });
  }

  function draw(e) {
    $('certMsg').textContent = 'กำลังสร้างเกียรติบัตร…';
    OHCert.render(cfg, { p: e.p, f: e.f, l: e.l, sc: e.sc, lv: e.lv, id: e.id }).then(function (blob) {
      if (certUrl) URL.revokeObjectURL(certUrl);
      certUrl = URL.createObjectURL(blob);
      var fname = 'เกียรติบัตร-' + (e.f || '') + '-' + (e.l || '') + '.jpg';
      $('certImg').src = certUrl;
      $('certDl').href = certUrl;
      $('certDl').setAttribute('download', fname);
      var file = null;
      try { file = new File([blob], fname, { type: 'image/jpeg' }); } catch (x) { file = null; }
      var canShare = false;
      try { canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] })); } catch (x) { canShare = false; }
      $('certShare').hidden = !canShare;
      $('certShare').onclick = function () {
        navigator.share({ files: [file], title: 'เกียรติบัตร' }).catch(function () { /* ผู้ใช้ยกเลิก */ });
      };
      $('certWait').hidden = true;
      $('certDone').hidden = false;
    }, function (err) {
      certErr('สร้างเกียรติบัตรไม่สำเร็จ: ' + ((err && err.message) || err));
    });
  }

  function certErr(t) {
    $('certWait').hidden = true;
    $('certErr').textContent = t;
    $('certErr').hidden = false;
  }

  // ======================================================================
  // ปุ่มย้อนกลับของเครื่อง
  // ======================================================================
  function pushState(v) { try { history.pushState({ v: v }, '', location.href); } catch (x) { /* ignore */ } }
  function replaceState(v) { try { history.replaceState({ v: v }, '', location.href); } catch (x) { /* ignore */ } }
  function goBack() {
    if (history.state && history.state.v) history.back();
    else showPass();
  }
  window.addEventListener('popstate', function () {
    if (view === 'vSurvey' || view === 'vCert') showPass();
  });

  // ======================================================================
  // ปุ่ม/เหตุการณ์
  // ======================================================================
  $('regForm').addEventListener('submit', submitReg);
  $('regCancel').onclick = function () { if (cur()) showPass(); };
  $('fPre').addEventListener('click', function (ev) {
    var b = ev.target.closest('.chip');
    if (!b) return;
    sel.p = b.getAttribute('data-v');
    $('fPre').classList.remove('bad-field');
    markChips();
  });
  $('fLevel').addEventListener('click', function (ev) {
    var b = ev.target.closest('.chip');
    if (!b) return;
    sel.lv = b.getAttribute('data-v');
    $('fLevel').classList.remove('bad-field');
    markChips();
  });
  $('people').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-id]');
    if (b) select(b.getAttribute('data-id'));
  });
  $('refreshBtn').onclick = function () { refresh(false); };
  $('editBtn').onclick = function () { showReg('edit'); };
  $('addBtn').onclick = function () { showReg('new'); };
  $('copyBtn').onclick = function () {
    var e = cur();
    if (!e) return;
    OH.copy(OH.passUrl(e.id)).then(function () { OH.toast('คัดลอกลิงก์แล้ว — เปิดลิงก์นี้เพื่อกลับมาที่พาสปอร์ต', 'ok'); },
      function () { OH.toast(OH.passUrl(e.id), '', 6000); });
  };
  $('forgetBtn').onclick = function () {
    var e = cur();
    if (!e || e.tok) return;
    if (!confirm('เอาพาสปอร์ตของ ' + (nameOf(e) || OH.fmt(e.id)) + ' ออกจากเครื่องนี้?')) return;
    removeEntry(e.id);
    store.cur = store.list.length ? store.list[store.list.length - 1].id : '';
    save();
    setHash(store.cur);
    if (store.cur) showPass(); else showReg('new');
  };
  $('goal').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act]');
    if (!b) return;
    if (b.getAttribute('data-act') === 'survey') openSurvey(); else openCert(false);
  });
  $('qList').addEventListener('click', function (ev) {
    var b = ev.target.closest('.lk button');
    if (!b) return;
    Array.prototype.forEach.call(b.parentNode.children, function (x) { x.classList.toggle('on', x === b); });
    saveDraft();
  });
  $('qList').addEventListener('change', function (ev) {
    var q = ev.target.closest('.q');
    if (q) Array.prototype.forEach.call(q.querySelectorAll('.opt'), function (o) { o.classList.toggle('on', o.querySelector('input').checked); });
    saveDraft();
  });
  $('qList').addEventListener('input', function () { saveDraft(); });
  $('svSend').onclick = sendSurvey;
  $('svBack').onclick = goBack;
  $('certBack').onclick = goBack;

  $('qrBox').onclick = function () {
    var e = cur();
    if (!e) return;
    $('qrBig').innerHTML = $('qrBox').innerHTML;
    $('qrBigCode').textContent = OH.fmt(e.id);
    $('qrBigName').textContent = nameOf(e);
    $('qrFull').hidden = false;
    flags.qrAt = Date.now();
  };
  $('qrFull').onclick = function () {
    $('qrFull').hidden = true;
    if (Date.now() - flags.qrAt > 2500) refresh(true);   // เปิด QR ค้างไว้ = น่าจะเพิ่งให้ครูสแกน
  };

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    var e = cur();
    if (view === 'vPass' && e && $('qrFull').hidden && Date.now() - (e.t || 0) > 20000) refresh(true);
    syncNow();
  });
  window.addEventListener('online', function () { syncDelay = 3000; syncNow(); });
  window.addEventListener('hashchange', function () {
    var id = hashId();
    if (id && id !== store.cur) start();
  });

  OH.sw();
  start();
})();
