'use strict';
// test-telemetry.js — юнит-тесты чистых хелперов lampa-telemetry.js (Node).
const assert = require('assert');
const t = require('./lampa-telemetry.js');

function fakeRanges(list) {
  return {
    length: list.length,
    start: i => list[i][0],
    end: i => list[i][1],
  };
}

// rangeStats: один диапазон, позиция внутри
{
  const r = t.rangeStats(fakeRanges([[0, 100]]), 40);
  assert.strictEqual(r.ranges, 1);
  assert.strictEqual(r.total, 100);
  assert.strictEqual(r.ahead, 60);
  assert.strictEqual(r.behind, 0);
  assert.strictEqual(r.gaps, 0);
}
// два диапазона с дырой, позиция во втором
{
  const r = t.rangeStats(fakeRanges([[0, 50], [60, 200]]), 100);
  assert.strictEqual(r.ranges, 2);
  assert.strictEqual(r.total, 190);
  assert.strictEqual(r.ahead, 100);
  assert.strictEqual(r.behind, 50);
  assert.strictEqual(r.gaps, 1);
}
// позиция за пределами всех диапазонов
{
  const r = t.rangeStats(fakeRanges([[0, 10]]), 500);
  assert.strictEqual(r.ahead, 0);
  assert.strictEqual(r.behind, 10);
}
// пустой/битый TimeRanges
{
  const r = t.rangeStats(null, 10);
  assert.deepStrictEqual(r, { ranges: 0, total: 0, ahead: 0, behind: 0, gaps: 0 });
  const r2 = t.rangeStats({ length: 2, start: () => { throw new Error('x'); }, end: () => 5 }, 1);
  assert.strictEqual(r2.ranges, 2);
  assert.strictEqual(r2.total, 0);
}
// memStats без performance.memory
{
  assert.strictEqual(t.memStats(), null);
}
// videoState на фейковом video-элементе
{
  const fakeVideo = {
    currentTime: 12.3456,
    paused: false,
    ended: false,
    readyState: 4,
    networkState: 2,
    playbackRate: 1,
    duration: 3600.5,
    videoWidth: 1920,
    videoHeight: 1080,
    buffered: fakeRanges([[0, 30]]),
    played: fakeRanges([[0, 12]]),
    seekable: fakeRanges([[0, 3600]]),
    error: null,
    getVideoPlaybackQuality: () => ({ totalVideoFrames: 1000, droppedVideoFrames: 3 }),
  };
  const st = t.videoState(fakeVideo);
  assert.strictEqual(st.t, 12.35);
  assert.strictEqual(st.dur, 3601);
  assert.strictEqual(st.buffered.ahead, 17.65);
  assert.strictEqual(st.frames.dropped, 3);
  assert.strictEqual(st.mem, null); // в Node без performance.memory
  assert.strictEqual(st.error, undefined);
}
// videoState с ошибкой плеера и без getVideoPlaybackQuality
{
  const fakeVideo = {
    currentTime: 0, paused: true, ended: false,
    readyState: 0, networkState: 3, playbackRate: 1,
    duration: Infinity, videoWidth: 0, videoHeight: 0,
    buffered: fakeRanges([]), played: fakeRanges([]), seekable: fakeRanges([]),
    error: { code: 2, message: 'network' },
  };
  const st = t.videoState(fakeVideo);
  assert.strictEqual(st.dur, null);
  assert.strictEqual(st.frames, null);
  assert.deepStrictEqual(st.error, { code: 2, msg: 'network' });
}
console.log('test-telemetry.js: все проверки пройдены');
