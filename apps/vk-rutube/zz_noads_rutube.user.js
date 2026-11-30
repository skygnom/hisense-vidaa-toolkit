// ==UserScript==
// @name Rutube VIDAA no-ads
// @description Removes instream/pause/skin ads from the Rutube Hisense/VIDAA TV client (tv-vidaa.rutube.ru) by nulling the "advert" section of /api/play/options/ responses. Content playback is untouched: video_balancer/m3u8 and all other fields pass through unmodified.
// @match https://tv-vidaa.rutube.ru/*
// @match https://rutube.ru/tv-release/*
// @match https://rutube.ru/*
// @run-at document-start
// ==/UserScript==

(function () {
    'use strict';

    var LOG = '[noads-rutube]';

    // play-options endpoint family whose JSON carries the ad schedule
    var API_RE = /\/api\/play\/options\//;

    // Fields the TV client turns into ad breaks (parseAdverts in main.*.js):
    //   advert.video.ad_breaks[]      -> VAST url_templates (preroll/midroll/postroll)
    //   appearance.advert_skin_type   -> player skin banner
    // Setting advert to null makes parseAdverts() return false, so the player
    // never builds advertTemplates and never fires a single VAST request.
    function sanitizeJson(text) {
        var data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            return null; // not JSON -> leave response untouched
        }
        var changed = false;
        if (data && typeof data === 'object') {
            if ('advert' in data && data.advert != null &&
                !(Array.isArray(data.advert) && data.advert.length === 0)) {
                data.advert = null;
                changed = true;
            }
            if (data.appearance && typeof data.appearance === 'object' &&
                data.appearance.advert_skin_type != null) {
                data.appearance.advert_skin_type = null;
                changed = true;
            }
        }
        if (!changed) return null;
        try {
            console.log(LOG, 'advert section stripped from play-options');
            return JSON.stringify(data);
        } catch (e) {
            return null;
        }
    }

    // ---- fetch hook -------------------------------------------------------
    if (window.fetch) {
        var origFetch = window.fetch;
        window.fetch = function (input, init) {
            var url = (typeof input === 'string') ? input : (input && input.url) || '';
            if (!API_RE.test(url)) {
                return origFetch.apply(this, arguments);
            }
            return origFetch.apply(this, arguments).then(function (resp) {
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

    // ---- XMLHttpRequest hook ----------------------------------------------
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    var protoGetText = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
    var protoGetResp = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');

    function sanitizeValue(val) {
        if (typeof val === 'string' && val.length) {
            var patched = sanitizeJson(val);
            return patched !== null ? patched : val;
        }
        if (val && typeof val === 'object') {
            // responseType 'json': mutate the parsed object in place
            if ('advert' in val && val.advert != null &&
                !(Array.isArray(val.advert) && val.advert.length === 0)) {
                val.advert = null;
                console.log(LOG, 'advert section stripped from play-options (json)');
            }
            if (val.appearance && typeof val.appearance === 'object' &&
                val.appearance.advert_skin_type != null) {
                val.appearance.advert_skin_type = null;
            }
        }
        return val;
    }

    XMLHttpRequest.prototype.open = function (method, url) {
        this.__noadsUrl = String(url || '');
        return origOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function () {
        if (this.__noadsUrl && API_RE.test(this.__noadsUrl)) {
            var xhr = this;
            try {
                if (protoGetText && protoGetText.get) {
                    Object.defineProperty(xhr, 'responseText', {
                        configurable: true,
                        get: function () {
                            return sanitizeValue(protoGetText.get.call(xhr));
                        }
                    });
                }
                if (protoGetResp && protoGetResp.get) {
                    Object.defineProperty(xhr, 'response', {
                        configurable: true,
                        get: function () {
                            return sanitizeValue(protoGetResp.get.call(xhr));
                        }
                    });
                }
            } catch (e) { /* leave request as is */ }
        }
        return origSend.apply(this, arguments);
    };

    console.log(LOG, 'installed');
})();
