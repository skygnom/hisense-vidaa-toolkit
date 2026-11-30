// Local checks for zz_noads_rutube.user.js / zz_noads_vk.user.js
// Runs the userscripts in a mocked browser environment (Node 22+, no TV needed).
// Usage: node run-tests.cjs
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PATCH_DIR = __dirname;
const RUTUBE_DIR = path.join(__dirname, '..', 'rutube');

let failures = 0;
function check(name, cond, extra) {
    if (cond) {
        console.log('PASS  ' + name);
    } else {
        failures++;
        console.log('FAIL  ' + name + (extra ? ' :: ' + extra : ''));
    }
}

// ---------------------------------------------------------------------------
// Browser environment mock
// ---------------------------------------------------------------------------
function makeEnv() {
    const logs = [];
    const env = {};
    const silent = { log: (...a) => logs.push(a.join(' ')), warn: () => {}, error: () => {} };

    class MockXHR {
        constructor() { this.__mockResponseText = ''; this.__mockResponse = ''; }
        open(method, url) { this.__opened = [method, url]; }
        send() {}
        static get logs() { return logs; }
    }
    Object.defineProperty(MockXHR.prototype, 'responseText', {
        configurable: true,
        get() { return this.__mockResponseText; }
    });
    Object.defineProperty(MockXHR.prototype, 'response', {
        configurable: true,
        get() { return this.__mockResponse; }
    });

    class MockNode {
        constructor(tag) { this.tagName = tag; this.src = ''; this.children = []; }
        appendChild(n) { this.children.push(n); env.appended.push(n); return n; }
        insertBefore(n) { this.children.push(n); env.appended.push(n); return n; }
    }

    env.location = { href: 'https://tv-vidaa.rutube.ru/' };
    env.console = silent;
    env.logs = logs;
    env.appended = [];
    env.XMLHttpRequest = MockXHR;
    env.Node = MockNode;
    env.Response = Response;
    env.URL = URL;
    env.Promise = Promise;
    env.fetchCalls = [];
    env.impl = async (url) => { throw new Error('fetch not stubbed: ' + url); };
    env.fetch = (...a) => env.impl(...a);

    env.window = env; // window === global scope inside the userscript
    return env;
}

function loadScript(env, file) {
    const code = fs.readFileSync(path.join(PATCH_DIR, file), 'utf8');
    vm.runInNewContext(code, env, { filename: file });
}

// ---------------------------------------------------------------------------
// Synthetic fixtures
// ---------------------------------------------------------------------------
function rutubePlayOptionsWithAds() {
    // based on the real po-3d59eef68f180b5de3444daef22ba204.json structure,
    // with a non-empty advert section the way parseAdverts() expects it
    const base = JSON.parse(fs.readFileSync(path.join(RUTUBE_DIR, 'po-3d59eef68f180b5de3444daef22ba204.json'), 'utf8'));
    base.advert = {
        video: {
            midroll_watch_time: 1, pause_watch_time: 0, postroll_window: 30,
            ad_breaks: [
                { name: 'preroll1', type: 1, priority: 1, url_templates: [
                    { priority: 1, url_template: 'https://ads.example.ru/vast?roll=preroll&ads_request_id={random}' }
                ] },
                { name: 'midroll50', type: 2, repeat: { interval: 50, count: 2, start: 50 }, url_templates: [
                    { priority: 1, url_template: 'https://ads.example.ru/vast?roll=midroll' }
                ] }
            ]
        }
    };
    base.appearance.advert_skin_type = 'banner';
    base.meta.advert_rule_id = 12345;
    return base;
}

function vkGetForPlayWithAds() {
    return {
        response: {
            items: [{
                id: 456240558, owner_id: -234512523, title: 'Test video',
                duration: 600,
                files: { 'hls': 'https://vkvd515-6ok.vkusercdn.net/hls/index.m3u8?sig=abc', 'mp4_720': 'https://vkvd515-6ok.vkusercdn.net/720.mp4' },
                ads: {
                    can_play: true,
                    midroll_percents: [50],
                    params: { puid1: 'x', sign: 'zzz', content_id: '456240558' },
                    sections: ['preroll', 'postroll'],
                    slot_id: 99, timeout: 30, autoplay_preroll: true
                },
                restriction: null
            }],
            count: 1
        }
    };
}

function vkAdsDataPause() {
    return {
        response: {
            pause: [
                { slot_id: 777, duration: 15, next_show_after: 3600, close_button_delay: 3, image: 'https://r.mradx.net/img/88/446967.png' }
            ],
            carousel: []
        }
    };
}

// ---------------------------------------------------------------------------
// Rutube script
// ---------------------------------------------------------------------------
async function testRutube() {
    console.log('--- zz_noads_rutube.user.js');

    // 1. play-options WITH ads via fetch -> advert nullified, content intact
    {
        const env = makeEnv();
        loadScript(env, 'zz_noads_rutube.user.js');
        const fixture = rutubePlayOptionsWithAds();
        const body = JSON.stringify(fixture);
        env.impl = async () => new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
        const resp = await env.window.fetch('https://rutube.ru/api/play/options/abc/?pver=v2&ad_ver=v2');
        const out = JSON.parse(await resp.text());
        check('rutube/fetch: advert removed', out.advert === null);
        check('rutube/fetch: skin removed', out.appearance.advert_skin_type === null);
        check('rutube/fetch: content urls intact', JSON.stringify(out.video_balancer) === JSON.stringify(fixture.video_balancer) && out.duration === fixture.duration && out.title === fixture.title);
        check('rutube/fetch: meta.advert_rule_id kept (stats only)', out.meta.advert_rule_id === 12345);
    }

    // 2. non-API url passes through untouched
    {
        const env = makeEnv();
        loadScript(env, 'zz_noads_rutube.user.js');
        const orig = new Response('SEGMENTDATA', { status: 200 });
        env.impl = async () => orig;
        const resp = await env.window.fetch('https://cdn.rutube.ru/video/abc.m3u8');
        check('rutube/fetch: media response untouched (same object)', resp === orig);
    }

    // 3. XHR path: play-options with ads sanitized
    {
        const env = makeEnv();
        loadScript(env, 'zz_noads_rutube.user.js');
        const xhr = new env.XMLHttpRequest();
        xhr.open('GET', 'https://rutube.ru/api/play/options/abc/?pver=v2');
        xhr.__mockResponseText = JSON.stringify(rutubePlayOptionsWithAds());
        xhr.send();
        const out = JSON.parse(xhr.responseText);
        check('rutube/xhr: advert removed', out.advert === null);
        check('rutube/xhr: skin removed', out.appearance.advert_skin_type === null);
    }

    // 4. all 7 saved real play-options responses pass through UNCHANGED
    {
        const env = makeEnv();
        loadScript(env, 'zz_noads_rutube.user.js');
        let allIdentical = true;
        for (const f of fs.readdirSync(RUTUBE_DIR).filter(f => /^po-.*\.json$/.test(f))) {
            const body = fs.readFileSync(path.join(RUTUBE_DIR, f), 'utf8');
            env.impl = async () => new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
            // eslint-disable-next-line no-await-in-loop
            const resp = await env.window.fetch('https://rutube.ru/api/play/options/x/?pver=v2');
            // eslint-disable-next-line no-await-in-loop
            const text = await resp.text();
            if (text !== body) { allIdentical = false; console.log('   changed: ' + f); }
        }
        check('rutube/regression: 7 real ad-free responses byte-identical', allIdentical);
    }
}

// ---------------------------------------------------------------------------
// VK script
// ---------------------------------------------------------------------------
async function testVk() {
    console.log('--- zz_noads_vk.user.js');

    // 1. video.getForPlay JSON with ads -> ads stripped, playback urls intact
    {
        const env = makeEnv();
        env.location = { href: 'https://strimora.com/prod/tvvkcom/v2.4.86/vidaa/index.html' };
        loadScript(env, 'zz_noads_vk.user.js');
        const fixture = vkGetForPlayWithAds();
        env.impl = async () => new Response(JSON.stringify(fixture), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
        const resp = await env.window.fetch('https://api.vkvideo.ru/method/video.getForPlay?v=5.199');
        const out = JSON.parse(await resp.text());
        const item = out.response.items[0];
        check('vk/fetch: ads stripped', item.ads === null);
        check('vk/fetch: hls url intact', item.files.hls === fixture.response.items[0].files.hls);
        check('vk/fetch: mp4 url intact', item.files.mp4_720 === fixture.response.items[0].files.mp4_720);
        check('vk/fetch: count intact', out.response.count === 1);
    }

    // 2. getAdsData pause banners emptied
    {
        const env = makeEnv();
        env.location = { href: 'https://strimora.com/' };
        loadScript(env, 'zz_noads_vk.user.js');
        const fixture = vkAdsDataPause();
        env.impl = async () => new Response(JSON.stringify(fixture), { status: 200, headers: { 'Content-Type': 'application/json' } });
        const resp = await env.window.fetch('https://api.vk.ru/method/video.getAdsData');
        const out = JSON.parse(await resp.text());
        check('vk/fetch: pause banners emptied', Array.isArray(out.response.pause) && out.response.pause.length === 0);
        check('vk/fetch: other keys intact', Array.isArray(out.response.carousel));
    }

    // 3. media segment NOT buffered/modified (non-json content type)
    {
        const env = makeEnv();
        env.location = { href: 'https://strimora.com/' };
        loadScript(env, 'zz_noads_vk.user.js');
        const orig = new Response('FAKESEGMENT', { status: 200, headers: { 'Content-Type': 'video/mp2t' } });
        env.impl = async () => orig;
        const resp = await env.window.fetch('https://vkvd515-6ok.vkusercdn.net/hls/seg1.ts?sig=abc');
        check('vk/fetch: video segment untouched (same object)', resp === orig);
    }

    // 4. ad-network requests blocked
    {
        const env = makeEnv();
        env.location = { href: 'https://strimora.com/' };
        loadScript(env, 'zz_noads_vk.user.js');
        let called = 0;
        env.impl = async () => { called++; return new Response('{}', { status: 200 }); };
        const r1 = await env.window.fetch('https://ad.mail.ru/vp?puid1=x&sign=z');
        const t1 = await r1.text();
        check('vk/fetch: ad.mail.ru/vp blocked with empty VAST', t1 === '<VAST version="3.0"></VAST>' && called === 0);
        await env.window.fetch('https://ad.mail.ru/mobile/123?asid=1');
        check('vk/fetch: ad.mail.ru/mobile blocked', called === 0);
        await env.window.fetch('https://r.mradx.net/img/88/446967.png');
        check('vk/fetch: mradx image blocked', called === 0);
        await env.window.fetch('https://yandex.ru/ads/system/adsdk.js');
        check('vk/fetch: yandex adsdk blocked', called === 0);
        await env.window.fetch('https://api.vk.ru/method/video.get');
        check('vk/fetch: api.vk.ru NOT blocked', called === 1);
    }

    // 5. XHR: ad request redirected to same-origin stub; json sanitized
    {
        const env = makeEnv();
        env.location = { href: 'https://strimora.com/' };
        loadScript(env, 'zz_noads_vk.user.js');
        const xhr = new env.XMLHttpRequest();
        xhr.open('GET', 'https://ad.mail.ru/vp?puid1=x');
        check('vk/xhr: ad url redirected', xhr.__opened[1] === '/__noads_blocked__');
        const xhr2 = new env.XMLHttpRequest();
        xhr2.open('GET', 'https://api.vk.ru/method/video.getForPlay');
        xhr2.__mockResponseText = JSON.stringify(vkGetForPlayWithAds());
        xhr2.send();
        const out = JSON.parse(xhr2.responseText);
        check('vk/xhr: ads stripped from responseText', out.response.items[0].ads === null);
    }

    // 6. <script src> guard
    {
        const env = makeEnv();
        env.location = { href: 'https://strimora.com/' };
        loadScript(env, 'zz_noads_vk.user.js');
        const head = new env.Node('HEAD');
        const ad = new env.Node('SCRIPT'); ad.src = 'https://yandex.ru/ads/system/adsdk.js';
        const ok = new env.Node('SCRIPT'); ok.src = 'https://strimora.com/tv-app/stv-player-sdk?file=app.js';
        head.appendChild(ad);
        head.appendChild(ok);
        check('vk/dom: adsdk.js script blocked', !env.appended.includes(ad));
        check('vk/dom: player sdk script allowed', env.appended.includes(ok));
    }

    // 7. ad-free JSON passes through unchanged
    {
        const env = makeEnv();
        env.location = { href: 'https://strimora.com/' };
        loadScript(env, 'zz_noads_vk.user.js');
        const clean = JSON.stringify({ response: { items: [{ id: 1, title: 'no ads here', files: { hls: 'https://x/y.m3u8' } }] } });
        env.impl = async () => new Response(clean, { status: 200, headers: { 'Content-Type': 'application/json' } });
        const resp = await env.window.fetch('https://api.vk.ru/method/video.get');
        const text = await resp.text();
        check('vk/regression: ad-free response byte-identical', text === clean);
    }
}

(async () => {
    await testRutube();
    await testVk();
    console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL TESTS PASSED');
    process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
