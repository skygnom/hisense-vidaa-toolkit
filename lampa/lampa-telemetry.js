/*
 * lampa-telemetry.js — диагностический плагин Lampa для расследования
 * остановки воспроизведения TorrServer на Hisense VIDAA Q0924 (Odin/Chromium).
 *
 * Класс данных: личное устройство, открытый код. Ничего не пишет на TV;
 * живёт только в памяти страницы до перезапуска Lampa.
 *
 * Что делает:
 *  - находит <video> на странице (Lampa использует один элемент) и вешает
 *    слушатели событий (stalled, waiting, error, progress, ...);
 *  - каждые SAMPLE_MS снимает состояние: currentTime, buffered/played/seekable
 *    (диапазоны и суммарные секунды), readyState/networkState,
 *    performance.memory (на Q0924 включён --enable-precise-memory-info,
 *    значения реальные), getVideoPlaybackQuality (потерянные кадры =
 *    косвенный признак здоровья декодера);
 *  - отслеживает смену видео (currentSrc) и события pause/ended;
 *  - при затыке > STALL_NOTY_MS показывает Lampa.Noty с меткой времени;
 *  - пачками шлёт телеметрию POSTом на COLLECTOR_URL (LAN-сервер collect.py;
 *    CORS там открыт, no-cors POST с text/plain не требует preflight).
 *
 * Мягкая очистка (по умолчанию ВКЛ, не ломает перемотку — только GC JS-кучи,
 * медиабуфер и позиция не трогаются):
 *  - пауза дольше PAUSE_GC_MS  -> window.gc();
 *  - смена видео (src)          -> window.gc();
 *  - во время воспроизведения: если heap > HEAP_GC_PCT % лимита и прошло
 *    GC_MIN_GAP_MS с прошлого GC -> window.gc();
 *  Каждое срабатывание логируется событием cleanup-gc (в телеметрии видно,
 *  диагностика чистая или с очисткой). Отключить: window.LAMPA_DIAG_CLEANUP=false
 *  до загрузки плагина. window.gc доступен: renderer стартует с --expose-gc.
 *  ВАЖНО: освободить медиабуфер progressive-плеера из JS невозможно
 *  (нет API); очистка ограничена JS-кучей. Управление медиабуфером — только
 *  флаги Chromium (см. patch/) либо настройки TorrServer/Lampa.
 *
 * Установка: Lampa -> Настройки -> Расширения -> Добавить плагин ->
 *   http://<LAN-хост>:8877/lampa-telemetry.js
 * collect.py сам подставляет адрес приёмника вместо __DIAG_COLLECTOR_URL__
 * по Host-заголовку запроса. Если файл отдаётся другим сервером — задать
 * window.LAMPA_DIAG_URL до загрузки плагина или отредактировать строку ниже.
 *
 * Экспортирует чистые хелперы в module.exports при запуске под Node (тесты).
 */
(function (global) {
  'use strict';

  var COLLECTOR_URL = (global && global.LAMPA_DIAG_URL) || '__DIAG_COLLECTOR_URL__';
  var CLEANUP = !(global && global.LAMPA_DIAG_CLEANUP === false);
  var SAMPLE_MS = 5000;
  var FLUSH_MS = 30000;
  var FLUSH_COUNT = 20;
  var STALL_NOTY_MS = 20000;
  var MAX_QUEUE = 500;
  var PAUSE_GC_MS = 30000;
  var HEAP_GC_PCT = 70;
  var GC_MIN_GAP_MS = 60000;

  function rangeStats(tr, now) {
    // tr — TimeRanges-подобный объект {length, start(i), end(i)}
    var out = { ranges: 0, total: 0, ahead: 0, behind: 0, gaps: 0 };
    if (!tr || typeof tr.length !== 'number') return out;
    out.ranges = tr.length;
    var prevEnd = null;
    for (var i = 0; i < tr.length; i++) {
      var s, e;
      try { s = tr.start(i); e = tr.end(i); } catch (err) { continue; }
      out.total += Math.max(0, e - s);
      if (typeof now === 'number') {
        if (s <= now && now <= e) out.ahead = Math.max(out.ahead, e - now);
        if (e <= now) out.behind += e - s;
      }
      if (prevEnd !== null && s > prevEnd) out.gaps++;
      prevEnd = e;
    }
    out.total = Math.round(out.total * 100) / 100;
    out.ahead = Math.round(out.ahead * 100) / 100;
    out.behind = Math.round(out.behind * 100) / 100;
    return out;
  }

  function memStats() {
    var m = global.performance && global.performance.memory;
    if (!m) return null;
    var mb = 1024 * 1024;
    return {
      usedMB: Math.round(m.usedJSHeapSize / mb),
      totalMB: Math.round(m.totalJSHeapSize / mb),
      limitMB: Math.round(m.jsHeapSizeLimit / mb)
    };
  }

  function frameStats(v) {
    try {
      if (typeof v.getVideoPlaybackQuality !== 'function') return null;
      var q = v.getVideoPlaybackQuality();
      return { total: q.totalVideoFrames, dropped: q.droppedVideoFrames };
    } catch (e) { return null; }
  }

  function videoState(v) {
    var st = {
      t: Math.round((v.currentTime || 0) * 100) / 100,
      paused: !!v.paused,
      ended: !!v.ended,
      rs: v.readyState,
      ns: v.networkState,
      rate: v.playbackRate,
      dur: isFinite(v.duration) ? Math.round(v.duration) : null,
      vw: v.videoWidth || 0,
      vh: v.videoHeight || 0,
      buffered: rangeStats(v.buffered, v.currentTime),
      played: rangeStats(v.played, v.currentTime),
      seekable: rangeStats(v.seekable, v.currentTime),
      mem: memStats(),
      frames: frameStats(v)
    };
    if (v.error) {
      st.error = { code: v.error.code, msg: String(v.error.message || '') };
    }
    return st;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      rangeStats: rangeStats,
      memStats: memStats,
      videoState: videoState,
      frameStats: frameStats
    };
    return;
  }

  var session = String(Math.random()).slice(2, 10) + '-' + Date.now();
  var queue = [];
  var hookedVideos = [];
  var lastProgressAt = Date.now();
  var lastPos = -1;
  var stallSince = 0;
  var pauseSince = 0;
  var pauseGcDone = false;
  var lastGcAt = 0;
  var lastSrc = '';

  function push(type, data) {
    var rec = { s: session, ts: new Date().toISOString(), type: type };
    if (data) rec.data = data;
    queue.push(rec);
    if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
    if (queue.length >= FLUSH_COUNT) flush();
  }

  function sendHttp(body, cb) {
    if (typeof global.fetch === 'function') {
      try {
        global.fetch(COLLECTOR_URL, {
          method: 'POST',
          mode: 'no-cors',
          keepalive: true,
          headers: { 'Content-Type': 'text/plain' },
          body: body
        }).then(function () { cb(true); }, function () { cb(false); });
        return;
      } catch (e) { /* fallthrough */ }
    }
    try {
      var x = new XMLHttpRequest();
      x.open('POST', COLLECTOR_URL, true);
      x.setRequestHeader('Content-Type', 'text/plain');
      x.onreadystatechange = function () { if (x.readyState === 4) cb(x.status < 400); };
      x.onerror = function () { cb(false); };
      x.send(body);
    } catch (e2) { cb(false); }
  }

  function flush() {
    if (!queue.length) return;
    var body = JSON.stringify({ batch: queue });
    queue = [];
    sendHttp(body, function (ok) { if (!ok) beacon(body); });
  }

  function beacon(body) {
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(COLLECTOR_URL, body)) return;
    } catch (e) {}
    try {
      var img = new Image();
      img.src = COLLECTOR_URL + '?b=' + encodeURIComponent(body.slice(0, 1800));
    } catch (e2) {}
  }

  function noty(text) {
    try {
      if (global.Lampa && Lampa.Noty && Lampa.Noty.show) Lampa.Noty.show(text, { time: 8000 });
    } catch (e) {}
  }

  function maybeGc(reason) {
    if (!CLEANUP) return false;
    var now = Date.now();
    if (now - lastGcAt < GC_MIN_GAP_MS) return false;
    if (typeof global.gc !== 'function') return false;
    try { global.gc(); } catch (e) { return false; }
    lastGcAt = now;
    push('cleanup-gc', { reason: reason, mem: memStats() });
    return true;
  }

  function gcIfHeapHigh() {
    var m = memStats();
    if (!m || !m.limitMB) return;
    if (m.usedMB * 100 >= m.limitMB * HEAP_GC_PCT) maybeGc('heap-high');
  }

  var EVENTS = ['stalled', 'waiting', 'playing', 'play', 'pause', 'seeking', 'seeked',
                'ended', 'error', 'emptied', 'abort', 'suspend', 'progress',
                'canplay', 'canplaythrough', 'loadeddata', 'ratechange'];

  function hookVideo(v) {
    if (hookedVideos.indexOf(v) >= 0) return;
    hookedVideos.push(v);
    lastSrc = String(v.currentSrc || v.src || '');
    push('video-found', { src: lastSrc.slice(0, 300) });
    EVENTS.forEach(function (ev) {
      v.addEventListener(ev, function () {
        var st = videoState(v);
        if (ev === 'progress') { lastProgressAt = Date.now(); lastPos = st.t; return; } // слишком частое
        if (ev === 'error') noty('DIAG video error code=' + (st.error ? st.error.code : '?'));
        if (ev === 'stalled' || ev === 'waiting') { if (!stallSince) stallSince = Date.now(); }
        if (ev === 'playing') { stallSince = 0; pauseSince = 0; pauseGcDone = false; }
        if (ev === 'pause') { pauseSince = Date.now(); pauseGcDone = false; }
        push('event-' + ev, st);
        if ((ev === 'error' || ev === 'ended' || ev === 'stalled')) flush();
      }, true);
    });
  }

  function sample() {
    var videos = document.querySelectorAll('video');
    for (var i = 0; i < videos.length; i++) {
      hookVideo(videos[i]);
      var v = videos[i];
      var src = String(v.currentSrc || v.src || '');
      if (src && lastSrc && src !== lastSrc) {
        push('video-switch', { from: lastSrc.slice(0, 300), to: src.slice(0, 300) });
        maybeGc('video-switch');
        lastSrc = src;
      }
      if (v.paused && !v.currentTime) continue;
      var st = videoState(v);
      if (st.t !== lastPos) { lastProgressAt = Date.now(); lastPos = st.t; }
      var stuckMs = Date.now() - lastProgressAt;
      st.stuckMs = stuckMs;
      if (stallSince && Date.now() - stallSince > STALL_NOTY_MS) {
        noty('DIAG затык ' + Math.round((Date.now() - stallSince) / 1000) + 'c, t=' + st.t +
             's, ahead=' + st.buffered.ahead + 's, heap=' + (st.mem ? st.mem.usedMB : '?') + 'MB');
        stallSince = Date.now(); // не спамить
      }
      if (pauseSince && !pauseGcDone && Date.now() - pauseSince > PAUSE_GC_MS) {
        pauseGcDone = true;
        maybeGc('pause-long');
      }
      if (!v.paused) gcIfHeapHigh();
      push('sample', st);
    }
  }

  push('boot', {
    href: String(location.href).slice(0, 200),
    ua: String(navigator.userAgent).slice(0, 300),
    screen: [global.screen && screen.width, global.screen && screen.height, global.devicePixelRatio],
    mem: memStats(),
    gcExposed: typeof global.gc === 'function',
    cleanup: CLEANUP,
    collector: COLLECTOR_URL.slice(0, 120),
    lampa: !!(global.Lampa)
  });
  noty('DIAG плагин активен, сбор -> ' + COLLECTOR_URL);
  setInterval(sample, SAMPLE_MS);
  setInterval(flush, FLUSH_MS);
  global.addEventListener('beforeunload', flush);
  global.addEventListener('pagehide', flush);
})(typeof window !== 'undefined' ? window : globalThis);
