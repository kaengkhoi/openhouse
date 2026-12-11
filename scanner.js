/* กล้องสแกน QR — ใช้ BarcodeDetector ของเครื่องถ้ามี (Chrome บน Android) ไม่งั้นใช้ jsQR (โหลดเมื่อจำเป็น)
 * OHScanner(video, onCode(text), onState(state, msg)) → {start, stop, switchCam, isRunning} */
window.OHScanner = function (video, onCode, onState) {
  'use strict';
  var stream = null, timer = null, det = null, useJsQR = false, canvas = null, ctx = null;
  var facing = 'environment', running = false, busy = false;

  function state(s, msg) { if (onState) onState(s, msg || ''); }

  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'vendor/jsQR.js';
      s.onload = function () { if (window.jsQR) res(); else rej(new Error('โหลดตัวอ่าน QR ไม่สำเร็จ')); };
      s.onerror = function () { rej(new Error('โหลดตัวอ่าน QR ไม่สำเร็จ — ตรวจอินเทอร์เน็ตแล้วลองใหม่')); };
      document.head.appendChild(s);
    });
  }

  function pickEngine() {
    if (det || useJsQR) return Promise.resolve();
    var p = Promise.resolve(false);
    if ('BarcodeDetector' in window) {
      p = Promise.resolve().then(function () {
        var B = window.BarcodeDetector;
        return B.getSupportedFormats ? B.getSupportedFormats() : ['qr_code'];
      }).then(function (formats) {
        if (!formats || formats.indexOf('qr_code') < 0) return false;
        det = new window.BarcodeDetector({ formats: ['qr_code'] });
        return true;
      }).catch(function () { det = null; return false; });
    }
    return p.then(function (ok) {
      if (!ok) return loadJsQR().then(function () { useJsQR = true; });
    });
  }

  function errText(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'ยังไม่ได้อนุญาตให้ใช้กล้อง — แตะรูปกุญแจ/ตั้งค่าเว็บไซต์ที่แถบที่อยู่ → อนุญาตกล้อง แล้วกดเริ่มสแกนอีกครั้ง';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'ไม่พบกล้องในเครื่องนี้';
    if (n === 'NotReadableError' || n === 'AbortError') return 'กล้องถูกแอปอื่นใช้อยู่ — ปิดแอปกล้อง/วิดีโอคอลแล้วลองใหม่';
    return (e && e.message) || 'เปิดกล้องไม่สำเร็จ';
  }

  function start() {
    if (running) return Promise.resolve();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      var msg = window.isSecureContext === false ? 'ต้องเปิดหน้านี้ผ่าน https:// จึงใช้กล้องได้'
        : 'เบราว์เซอร์นี้เปิดกล้องไม่ได้ — เปิดลิงก์นี้ด้วย Chrome หรือ Safari (ไม่ใช่ในแอป LINE/Facebook)';
      state('error', msg);
      return Promise.reject(new Error(msg));
    }
    state('starting');
    return pickEngine().then(function () {
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
    }).then(function (s) {
      stream = s;
      video.setAttribute('playsinline', '');
      video.muted = true;
      video.srcObject = s;
      video.classList.toggle('mirror', facing === 'user');
      return video.play();
    }).then(function () {
      running = true;
      state('running');
      loop();
    }).catch(function (e) {
      stopTracks();
      state('error', errText(e));
      throw e;
    });
  }

  function loop() {
    if (running) timer = setTimeout(tick, det ? 110 : 140);
  }

  function tick() {
    if (!running) return;
    if (busy || video.readyState < 2) { loop(); return; }
    if (det) {
      busy = true;
      det.detect(video).then(function (codes) {
        busy = false;
        if (running && codes && codes.length && codes[0].rawValue) onCode(codes[0].rawValue);
        loop();
      }, function () { busy = false; loop(); });
      return;
    }
    var vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) { loop(); return; }
    var side = Math.min(vw, vh) * 0.9, w = Math.round(Math.min(side, 560));
    if (!canvas) {
      canvas = document.createElement('canvas');
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (canvas.width !== w) { canvas.width = w; canvas.height = w; }
    try {
      ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, w, w);
      var img = ctx.getImageData(0, 0, w, w);
      var r = window.jsQR(img.data, w, w, { inversionAttempts: 'dontInvert' });
      if (r && r.data) onCode(r.data);
    } catch (e) { /* เฟรมเสีย ข้ามไป */ }
    loop();
  }

  function stopTracks() {
    if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
    stream = null;
  }

  function stop() {
    running = false;
    clearTimeout(timer);
    stopTracks();
    try { video.pause(); } catch (e) { /* ignore */ }
    video.srcObject = null;
    state('stopped');
  }

  function switchCam() {
    facing = facing === 'environment' ? 'user' : 'environment';
    stop();
    return start();
  }

  return { start: start, stop: stop, switchCam: switchCam, isRunning: function () { return running; } };
};
