/* เกียรติบัตรออนไลน์ — วาดบน canvas ในเครื่องผู้ใช้ (A4 แนวนอน 2339×1654 px ≈ 200 dpi) แล้วส่งออกเป็น JPEG (ไฟล์ ~0.5 MB แทน PNG ~3 MB · เร็วกว่าบนมือถือรุ่นเก่า)
 * แบบของระบบ: กรอบน้ำเงิน-ทอง + ตราโรงเรียน + ข้อความจากแท็บ "ตั้งค่า" ในชีต
 * แบบออกแบบเอง: ใส่ชื่อไฟล์ภาพพื้นหลัง (อยู่ใน web/img) ระบบพิมพ์แค่ชื่อและโรงเรียนทับตามตำแหน่ง % ที่ตั้งไว้
 * OHCert.render(cfg, {p, f, l, sc, id}) → Promise<Blob JPEG>
 * OHCert.show(blob, p) → ใส่รูปและปุ่ม บันทึกรูป / แชร์ / พิมพ์ ในหน้า (id: certImg certDl certShare certPrint) — หน้าพาสปอร์ตและหน้าค้นหาใช้ร่วมกัน */
window.OHCert = (function () {
  'use strict';
  var W = 2339, H = 1654;
  var SANS = "'Sarabun', 'Leelawadee UI', 'Thonburi', 'Noto Sans Thai', sans-serif";
  var SCRIPT = "'Charmonman', 'Sarabun', 'Leelawadee UI', 'Thonburi', serif";
  var NAVY = '#1e3a8a', GOLD = '#b8891a', INK = '#1f2937';

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function loadCss() {
    return new Promise(function (res) {
      if (document.getElementById('certFonts')) { res(); return; }
      var l = document.createElement('link');
      l.id = 'certFonts';
      l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Charmonman:wght@700&family=Sarabun:wght@400;700&display=swap';
      l.onload = function () { res(); };
      l.onerror = function () { res(); };
      document.head.appendChild(l);
      setTimeout(res, 4000);
    });
  }

  /** โหลดฟอนต์ให้ครบก่อนวาด (ฟอนต์ Google แยกชุดอักษรไทย ต้องขอด้วยข้อความไทยจริง) — ไม่มีเน็ตก็ใช้ฟอนต์เครื่อง */
  function loadFonts(sample) {
    return loadCss().then(function () {
      if (!document.fonts || !document.fonts.load) return wait(800);
      var t = 'กขคงจ ' + sample;
      return Promise.race([
        Promise.all([
          document.fonts.load("700 120px 'Charmonman'", t),
          document.fonts.load("700 60px 'Sarabun'", t),
          document.fonts.load("400 60px 'Sarabun'", t)
        ]),
        wait(6000)
      ]);
    }).catch(function () { /* ใช้ฟอนต์สำรอง */ });
  }

  function loadImg(src) {
    return new Promise(function (res) {
      if (!src) { res(null); return; }
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = function () { res(null); };
      im.src = src;
    });
  }

  function setFont(ctx, weight, size, family) { ctx.font = weight + ' ' + size + 'px ' + family; }

  /** เขียนข้อความกึ่งกลาง ย่อขนาดเองถ้ายาวเกิน maxW · คืนความกว้างจริง */
  function text(ctx, str, x, y, o) {
    if (!str) return 0;
    var size = o.size;
    setFont(ctx, o.weight || 400, size, o.family || SANS);
    var w = ctx.measureText(str).width;
    if (w > o.maxW) {
      size = Math.max(12, Math.floor(size * o.maxW / w));
      setFont(ctx, o.weight || 400, size, o.family || SANS);
      w = ctx.measureText(str).width;
    }
    ctx.fillStyle = o.color || INK;
    ctx.fillText(str, x, y);
    return w;
  }

  function diamond(ctx, x, y, r) {
    ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fillStyle = GOLD;
    ctx.fill();
  }

  function nameText(ctx, name, y, maxW, size) {
    var w = text(ctx, name, W / 2, y, { size: size || 150, weight: 700, family: SCRIPT, color: NAVY, maxW: maxW });
    return w;
  }

  /** วัดบรรทัด: ขนาดหลังย่อให้พอดีความกว้าง + ความสูงหมึกจริง (อย่างน้อยเท่าบรรทัดปกติ ให้ระยะสม่ำเสมอ) */
  function measureLine(ctx, it, fk, maxW) {
    var o = it.o, size = Math.round(o.size * fk);
    setFont(ctx, o.weight || 400, size, o.family || SANS);
    var m = ctx.measureText(it.t);
    if (m.width > maxW) {
      size = Math.max(12, Math.floor(size * maxW / m.width));
      setFont(ctx, o.weight || 400, size, o.family || SANS);
      m = ctx.measureText(it.t);
    }
    var a = m.actualBoundingBoxAscent, d = m.actualBoundingBoxDescent;
    if (!(a >= 0) || !(d >= 0)) { a = size * (it.name ? 1.1 : 0.9); d = size * (it.name ? 0.5 : 0.3); }
    it.size = size;
    it.w = m.width;
    it.inkDesc = Math.max(d, size * 0.22);
    it.asc = Math.max(a, size * 0.78);
    it.desc = it.inkDesc + (it.name ? 34 : 0);          // ชื่อ: เผื่อเส้นทองใต้ชื่อ
  }

  function refCode(ctx, id, h) {
    if (!id) return;
    ctx.save();
    ctx.textAlign = 'right';
    setFont(ctx, 400, 26, SANS);
    ctx.fillStyle = 'rgba(55,65,81,.75)';
    ctx.fillText('เลขที่ ' + id.slice(0, 3) + '-' + id.slice(3, 6) + '-' + id.slice(6), W - 132, h - 128);
    ctx.restore();
  }

  function drawDefault(ctx, ce, p, logo, sign) {
    var name = ((p.p || '') + (p.f || '') + ' ' + (p.l || '')).trim();
    // พื้นและกรอบ
    var g = ctx.createRadialGradient(W / 2, H / 2, 200, W / 2, H / 2, 1500);
    g.addColorStop(0, '#fffefb');
    g.addColorStop(1, '#f8f0da');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = NAVY; ctx.lineWidth = 24; ctx.strokeRect(54, 54, W - 108, H - 108);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 6; ctx.strokeRect(90, 90, W - 180, H - 180);
    ctx.lineWidth = 2; ctx.strokeRect(106, 106, W - 212, H - 212);
    [[90, 90], [W - 90, 90], [90, H - 90], [W - 90, H - 90]].forEach(function (c) { diamond(ctx, c[0], c[1], 24); });
    if (logo) {
      ctx.save();
      ctx.globalAlpha = 0.06;
      ctx.drawImage(logo, (W - 1000) / 2, (H - 1000) / 2 + 60, 1000, 1000);
      ctx.restore();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    // เนื้อหาไหลจากบนลงล่าง: วัดขอบบน-ล่างของตัวอักษรจริงทุกบรรทัด (ฟอนต์ชื่อมีหาง/วรรณยุกต์สูง) แล้ววางไม่ให้ชนกัน
    // gap = ช่องว่างระหว่างหมึกบรรทัดบนกับบรรทัดนี้ · ข้อความน้อยขยายช่องว่าง ข้อความเยอะบีบช่องว่างก่อนแล้วค่อยย่อตัวอักษร
    var items = [];
    var posts = String(ce.post || '').split('|').map(function (s) { return s.trim(); }).filter(Boolean);
    if (ce.org1) items.push({ gap: 0, t: ce.org1, o: { size: 72, weight: 700, color: NAVY } });
    if (ce.org2) items.push({ gap: 24, t: ce.org2, o: { size: 46 } });
    if (ce.pre) items.push({ gap: 52, t: ce.pre, o: { size: 52 } });
    items.push({ gap: 46, name: 1, t: name, o: { size: 150, weight: 700, family: SCRIPT, color: NAVY } });
    if (p.sc) items.push({ gap: 40, t: p.sc, o: { size: 52 } });
    posts.forEach(function (t, i) { items.push({ gap: i || p.sc ? 26 : 40, t: t, o: { size: 52 } }); });
    if (ce.date) items.push({ gap: 30, t: ce.date, o: { size: 46 } });
    if (items[0]) items[0].gap = 0;

    var hasSig = !!(sign || ce.signer || ce.pos);
    var top = logo ? 130 + 210 + 44 : 190;
    var limit = hasSig ? (sign ? 1150 : 1290) : 1460;
    var fk = 1, gk = 1;
    function measureAll() {
      items.forEach(function (it) { measureLine(ctx, it, fk, it.name ? W - 560 : W - 480); });
    }
    function sum(f) { return items.reduce(function (a, it) { return a + f(it); }, 0); }
    measureAll();
    var avail = limit - top;
    var ink = sum(function (it) { return it.asc + it.desc; }), gaps = sum(function (it) { return it.gap; }) || 1;
    if (ink + gaps > avail) {
      gk = Math.max(0.45, (avail - ink) / gaps);
      if (ink + gaps * gk > avail) {
        fk = Math.max(0.7, (avail - gaps * gk) / ink);
        measureAll();
        ink = sum(function (it) { return it.asc + it.desc; });
      }
    } else {
      gk = Math.min(1.7, (avail - ink) / gaps);
    }
    var y = top + Math.max(0, (avail - ink - gaps * gk) / 2);
    if (logo) ctx.drawImage(logo, W / 2 - 105, 130, 210, 210);
    items.forEach(function (it) {
      y += it.gap * gk + it.asc;
      setFont(ctx, it.o.weight || 400, it.size, it.o.family || SANS);
      ctx.fillStyle = it.o.color || INK;
      ctx.fillText(it.t, W / 2, y);
      if (it.name) {
        var ly = y + it.inkDesc + 22;
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(W / 2 - it.w / 2 - 60, ly); ctx.lineTo(W / 2 + it.w / 2 + 60, ly);
        ctx.stroke();
        diamond(ctx, W / 2 - it.w / 2 - 72, ly, 9);
        diamond(ctx, W / 2 + it.w / 2 + 72, ly, 9);
      }
      y += it.desc;
    });

    // ผู้ลงนาม (ชิดล่าง)
    if (hasSig) {
      var by = H - 196;
      text(ctx, ce.pos, W / 2, by, { size: 42, maxW: 1100 });
      text(ctx, ce.signer, W / 2, by - 60, { size: 44, maxW: 1100 });
      if (sign) {
        var sh = 150, sw = Math.min(560, sign.naturalWidth * sh / sign.naturalHeight);
        ctx.drawImage(sign, W / 2 - sw / 2, by - 60 - 52 - sh, sw, sh);
      }
    }
    refCode(ctx, p.id, H);
  }

  function drawTemplate(ctx, ce, p, bg, h) {
    var name = ((p.p || '') + (p.f || '') + ' ' + (p.l || '')).trim();
    ctx.drawImage(bg, 0, 0, W, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    nameText(ctx, name, h * (ce.ny || 48) / 100, W * 0.78, 140);
    if (ce.sy && p.sc) text(ctx, p.sc, W / 2, h * ce.sy / 100, { size: 52, maxW: W * 0.7 });
    ctx.textBaseline = 'alphabetic';
    refCode(ctx, p.id, h);
  }

  function toBlob(cv) {
    return new Promise(function (res, rej) {
      if (cv.toBlob) {
        cv.toBlob(function (b) { if (b) res(b); else rej(new Error('สร้างรูปไม่สำเร็จ')); }, 'image/jpeg', 0.92);
        return;
      }
      try {
        var d = cv.toDataURL('image/jpeg', 0.92), bin = atob(d.split(',')[1]), arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        res(new Blob([arr], { type: 'image/jpeg' }));
      } catch (e) { rej(e); }
    });
  }

  function render(cfg, p) {
    var ce = (cfg && cfg.ce) || {};
    var sample = (p.p || '') + (p.f || '') + ' ' + (p.l || '') + (p.sc || '') + (ce.post || '') + (ce.org1 || '');
    return Promise.all([
      loadFonts(sample),
      loadImg('img/logo.png'),
      loadImg(ce.sign ? 'img/' + ce.sign : ''),
      loadImg(ce.bg ? 'img/' + ce.bg : '')
    ]).then(function (r) {
      var logo = r[1], sign = r[2], bg = r[3];
      var cv = document.createElement('canvas');
      var h = bg ? Math.round(W * bg.naturalHeight / bg.naturalWidth) : H;
      cv.width = W;
      cv.height = h;
      var ctx = cv.getContext('2d');
      if (bg) drawTemplate(ctx, ce, p, bg, h);
      else drawDefault(ctx, ce, p, logo, sign);
      return toBlob(cv);
    });
  }

  // ---------- ปุ่มของเกียรติบัตรที่วาดแล้ว ----------
  var shownUrl = '';
  function el(id) { return document.getElementById(id); }

  function show(blob, p) {
    if (shownUrl) URL.revokeObjectURL(shownUrl);
    var url = shownUrl = URL.createObjectURL(blob);
    var fname = 'เกียรติบัตร-' + (p.f || '') + '-' + (p.l || '') + '.jpg';
    el('certImg').src = url;
    el('certDl').href = url;
    el('certDl').setAttribute('download', fname);
    var file = null;
    try { file = new File([blob], fname, { type: 'image/jpeg' }); } catch (x) { file = null; }
    var canShare = false;
    try { canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] })); } catch (x) { canShare = false; }
    el('certShare').hidden = !canShare;
    el('certShare').onclick = function () {
      navigator.share({ files: [file], title: 'เกียรติบัตร' }).catch(function () { /* ผู้ใช้ยกเลิก */ });
    };
    if (el('certPrint')) el('certPrint').onclick = function () { printImg(url); };
  }

  /** พิมพ์เฉพาะเกียรติบัตร 1 แผ่น A4 แนวนอน (style.css: #print .pcert) — ในหน้าต่างพิมพ์เลือก "บันทึกเป็น PDF" ได้ */
  function printImg(url) {
    var box = el('print');
    if (!box) { box = document.createElement('div'); box.id = 'print'; document.body.appendChild(box); }
    box.innerHTML = '<div class="pcert"><img alt="เกียรติบัตร"></div>';
    var im = box.querySelector('img'), done = false;
    function go() { if (done) return; done = true; setTimeout(function () { window.print(); }, 120); }
    im.onload = go;
    im.onerror = go;
    im.src = url;
    if (im.complete) go();
    setTimeout(go, 2000);
  }

  return { render: render, show: show, print: printImg, W: W, H: H };
})();
