// ==UserScript==
// @name VK Video VIDAA no-ads
// @description Removes client-side ads from the VK Video TV client (strimora.com / tv.vk.ru / vkvideo.ru):
//   1) strips "ads"/"advert" objects from VK API JSON (video.getForPlay, audio, feeds) so the
//      stv-player-sdk never builds VAST urls (ad.mail.ru/vp) and never schedules preroll/midroll;
//   2) empties "pause" banner arrays (video.getAdsData, adv_on_pause);
//   3) blocks ad-network requests (ad.mail.ru, mradx.net, yandex.ru/ads) as a fallback, answering
//      VAST requests with an empty <VAST/> document so the player treats the break as "no ads".
//   Content playback (video_balancer / m3u8 / mp4 urls) is not touched.
// @match https://strimora.com/*
// @match https://tv.vk.ru/*
// @match https://vk.ru/*
// @match https://vkvideo.ru/*
// @match https://*.vkvideo.ru/*
// @run-at document-start
// ==/UserScript==

(function () {
    'use strict';

    var LOG = '[noads-vk]';

    // Ad-network hosts. Requests to these are client-side ad calls only;
    // content is served from vkvd*/okcdn/userapi CDN hosts which are NOT listed.
    var AD_HOST_RE = /(^|\.)(ad\.mail\.ru|mradx\.net)$/i;
    var AD_PATH_RE = /yandex\.ru\/ads\//i;

    var EMPTY_VAST = '<VAST version="3.0"></VAST>';

    function hostOf(url) {
        try {
            return new URL(url, location.href).hostname;
        } catch (e) {
            return '';
        }
    }

    function isAdRequest(url) {
        var u = String(url || '');
        if (AD_PATH_RE.test(u)) return true;
        return AD_HOST_RE.test(hostOf(u));
    }

    // ---- JSON sanitizing ----------------------------------------------------
    // Cheap pre-filter: only parse bodies that can contain ad payloads.
    function looksLikeAdJson(text) {
        return text.indexOf('"ads"') !== -1 ||
               text.indexOf('"advert"') !== -1 ||
               text.indexOf('"pause"') !== -1;
    }

    function isPauseBannerList(v) {
        if (!Array.isArray(v) || !v.length) return false;
        var it = v[0];
        return it && typeof it === 'object' &&
               ('slot_id' in it || 'next_show_after' in it || 'close_button_delay' in it);
    }

    function stripAdKeys(node, state) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
            for (var i = 0; i < node.length; i++) stripAdKeys(node[i], state);
            return;
        }
        if ('ads' in node && node.ads != null && typeof node.ads === 'object') {
            node.ads = null;
            state.changed = true;
        }
        if ('advert' in node && node.advert != null && typeof node.advert === 'object') {
            node.advert = null;
            state.changed = true;
        }
        if (isPauseBannerList(node.pause)) {
            node.pause = [];
            state.changed = true;
        }
        for (var k in node) {
            if (k === 'ads' || k === 'advert' || k === 'pause') continue;
            stripAdKeys(node[k], state);
        }
    }

    function sanitizeJson(text) {
        if (!looksLikeAdJson(text)) return null;
        var data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            return null;
        }
        var state = { changed: false };
        stripAdKeys(data, state);
        if (!state.changed) return null;
        try {
            console.log(LOG, 'ad fields stripped from API response');
            return JSON.stringify(data);
        } catch (e) {
            return null;
        }
    }

    function sanitizeObject(obj) {
        if (!obj || typeof obj !== 'object') return obj;
        var state = { changed: false };
        stripAdKeys(obj, state);
        if (state.changed) console.log(LOG, 'ad fields stripped from API response (json)');
        return obj;
    }

    // ---- fetch hook ---------------------------------------------------------
    if (window.fetch) {
        var origFetch = window.fetch;
        window.fetch = function (input, init) {
            var url = (typeof input === 'string') ? input : (input && input.url) || '';
            if (isAdRequest(url)) {
                console.log(LOG, 'blocked fetch', url.slice(0, 120));
                var body = /\/vp\b|vast/i.test(url) ? EMPTY_VAST : '';
                return Promise.resolve(new Response(body, {
                    status: 200,
                    headers: { 'Content-Type': /\/vp\b|vast/i.test(url) ? 'text/xml' : 'text/plain' }
                }));
            }
            return origFetch.apply(this, arguments).then(function (resp) {
                if (!resp || !resp.ok) return resp;
                // Never buffer media: only JSON API bodies are inspected.
                var ct = '';
                try { ct = resp.headers.get('Content-Type') || ''; } catch (e) {}
                if (ct.indexOf('json') === -1) return resp;
                return resp.clone().text().then(function (text) {
                    var patched = sanitizeJson(text);
                    if (patched === null) return resp;
                    return new Response(patched, {
                        status: resp.status,
                        statusText: resp.statusText,
                        headers: resp.headers
                    });
                }).catch(function () { return resp; });
            });
        };
    }

    // ---- XMLHttpRequest hook --------------------------------------------------
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    var protoGetText = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
    var protoGetResp = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');

    XMLHttpRequest.prototype.open = function (method, url) {
        url = String(url || '');
        if (isAdRequest(url)) {
            console.log(LOG, 'blocked xhr', url.slice(0, 120));
            // same-origin fast 404 -> the ad loader takes its error path and skips the break
            url = '/__noads_blocked__';
            this.__noadsBlocked = true;
        }
        this.__noadsUrl = url;
        return origOpen.call(this, method, url);
    };

    XMLHttpRequest.prototype.send = function () {
        if (!this.__noadsBlocked && this.__noadsUrl) {
            var xhr = this;
            try {
                if (protoGetText && protoGetText.get) {
                    Object.defineProperty(xhr, 'responseText', {
                        configurable: true,
                        get: function () {
                            var v = protoGetText.get.call(xhr);
                            if (typeof v === 'string' && v.length) {
                                var p = sanitizeJson(v);
                                return p !== null ? p : v;
                            }
                            return v;
                        }
                    });
                }
                if (protoGetResp && protoGetResp.get) {
                    Object.defineProperty(xhr, 'response', {
                        configurable: true,
                        get: function () {
                            var v = protoGetResp.get.call(xhr);
                            if (typeof v === 'string' && v.length) {
                                var p = sanitizeJson(v);
                                return p !== null ? p : v;
                            }
                            return sanitizeObject(v);
                        }
                    });
                }
            } catch (e) { /* leave request as is */ }
        }
        return origSend.apply(this, arguments);
    };

    // ---- <script src=...> guard (yandex adsdk.js is injected into <head>) -----
    function isAdScript(node) {
        return node && node.tagName === 'SCRIPT' && node.src && isAdRequest(node.src);
    }
    var origAppend = Node.prototype.appendChild;
    Node.prototype.appendChild = function (node) {
        if (isAdScript(node)) {
            console.log(LOG, 'blocked script', node.src);
            return node;
        }
        return origAppend.call(this, node);
    };
    var origInsert = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function (node, ref) {
        if (isAdScript(node)) {
            console.log(LOG, 'blocked script', node.src);
            return node;
        }
        return origInsert.call(this, node, ref);
    };

    console.log(LOG, 'installed');
})();
