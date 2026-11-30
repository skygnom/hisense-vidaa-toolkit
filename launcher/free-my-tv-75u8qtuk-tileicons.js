/* Full-tile app icons for the 75U8QTUK Free My TV native Home.
 *
 * Loads after free-my-tv-75u8qtuk-wallpapers.js and before the Russian locale
 * (so the locale translates the new preference row like any other).
 *
 * What it does:
 *   - adds a 7th Preferences row "Icons: full tile / normal", appended after
 *     "About / licenses" so every existing index-based handler (TV Settings 0,
 *     Theme 1, Manage shelf 2, Reorder 3, Wallpaper 4, About 5) keeps working
 *     unchanged. Row 6 lands on the second prefs page (the shared renderer
 *     pages prefs 6 rows at a time);
 *   - in "full" mode (the default) the icon fills the tile twice: a dimmed
 *     cover backdrop (static stacked gradient, no blur filter) plus a large
 *     centred contain logo that is never cropped. The launcher label shows
 *     only on the focused tile, on its own dark scrim, so it never overlaps
 *     text baked into the icon artwork;
 *   - safe fallback: cover applies once a one-shot Image probe confirms the
 *     icon decodes. Missing icons, load errors and environments without
 *     Image keep the stock contain layout. Small artwork is upscaled on
 *     purpose (owner decision after the V3 TV test: a soft large icon beats
 *     a tiny centred square). The probe result is cached per URL; the
 *     once-a-second clock tick repaints, so no extra refresh pass is needed;
 *   - persists iconsMode in the same sdk.storage key "alvidaa.freeMyTV". The
 *     inner save() writes a fresh {theme, favorites, wallpaper} object and
 *     would drop iconsMode, so the wrapper re-adds it after every save.
 *
 * No animation, no timers, no canvas, no network: probes only fire for icon
 * URLs the frontend already paints, and each URL is probed once.
 */
(function (root) {
  "use strict";
  var base = root.AlvidaaFreeMyTV;
  if (typeof base !== "function") throw new Error("75U8QTUK native frontend is required");

  var DEFAULT_MODE = "full";
  var LABELS = { full: "full tile", normal: "normal" };

  // url -> undefined (never seen) | null (probe in flight) | false (failed) | {w, h}
  var probed = {};

  function probe(url) {
    if (Object.prototype.hasOwnProperty.call(probed, url)) return;
    probed[url] = null;
    if (typeof root.Image !== "function") { probed[url] = false; return; }
    try {
      var img = new root.Image();
      img.onload = function () {
        probed[url] = { w: img.naturalWidth || img.width || 0, h: img.naturalHeight || img.height || 0 };
      };
      img.onerror = function () { probed[url] = false; };
      img.src = url;
    } catch (_) { probed[url] = false; }
  }

  // Any icon that decodes is covered, small ones included (owner decision:
  // upscale beats a tiny centred square). Only broken/undecodable URLs fall
  // back to the stock contain layout.
  function coverable(url) {
    return !!probed[url];
  }

  function iconUrl(style) {
    var match = typeof style.backgroundImage === "string" &&
      style.backgroundImage.match(/^url\((.*)\)$/);
    if (!match) return "";
    try { return JSON.parse(match[1]); } catch (_) { return ""; }
  }

  root.AlvidaaFreeMyTV = function (sdk) {
    var component = base(sdk);
    var methods = component.methods;

    function prefs() {
      try {
        var value = sdk.storage.get("alvidaa.freeMyTV");
        if (typeof value === "string") value = JSON.parse(value);
        return value && typeof value === "object" ? value : {};
      } catch (_) { return {}; }
    }

    var originalData = component.data;
    component.data = function () {
      var state = originalData.call(this);
      var saved = prefs().iconsMode;
      state.iconsMode = saved === "full" || saved === "normal" ? saved : DEFAULT_MODE;
      return state;
    };

    // The inner save() rewrites the prefs object without iconsMode; put it back.
    var originalSave = methods.save;
    methods.save = function () {
      originalSave.call(this);
      try {
        var value = sdk.storage.get("alvidaa.freeMyTV");
        if (typeof value === "string") value = JSON.parse(value);
        value = value && typeof value === "object" ? value : {};
        if (value.iconsMode === this.iconsMode) return;
        value.iconsMode = this.iconsMode;
        sdk.storage.set("alvidaa.freeMyTV", value);
      } catch (_) { return undefined; }
    };

    var originalList = methods.list;
    methods.list = function () {
      var items = originalList.call(this);
      if (this.view === "prefs") {
        items.push("Icons: " + (LABELS[this.iconsMode] || LABELS[DEFAULT_MODE]));
      }
      return items;
    };

    var originalSelect = methods.select;
    methods.select = function () {
      if (this.zone === "shelf" && this.view === "prefs" && this.index === 6) {
        this.iconsMode = this.iconsMode === "full" ? "normal" : "full";
        this.save();
        return;
      }
      return originalSelect.call(this);
    };

    var originalRender = component.render;
    component.render = function (h) {
      var vnode = originalRender.call(this, h);
      if (this.iconsMode !== "full") return vnode;
      var children = vnode && vnode.children;
      if (!Array.isArray(children)) return vnode;
      for (var i = 0; i < children.length; i++) {
        var kids = children[i] && children[i].children;
        // App tiles with an icon are exactly [icon div, label div]; gradient
        // and wallpaper overlays have no children, text rows have a string.
        if (!Array.isArray(kids) || kids.length !== 2) continue;
        var iconStyle = kids[0] && kids[0].data && kids[0].data.style;
        var labelStyle = kids[1] && kids[1].data && kids[1].data.style;
        if (!iconStyle || !labelStyle) continue;
        if (iconStyle.backgroundSize !== "contain") continue;
        var url = iconUrl(iconStyle);
        if (!url) continue;
        probe(url);
        if (!coverable(url)) continue;

        // V5 layout: the icon fills the tile twice — a dimmed cover backdrop
        // (static stacked gradient, no blur filter: cheap on Cobalt) plus a
        // large centred contain logo that is never cropped. The baked-in text
        // of the icon artwork (VK Видео, Wink, …) stays inside the logo area;
        // the launcher label shows only on the focused tile, on its own dark
        // scrim, so it never collides with the artwork.
        var focused = children[i].data && children[i].data.style &&
          typeof children[i].data.style.border === "string" &&
          children[i].data.style.border.indexOf("#79a9ff") >= 0;
        iconStyle.left = "0";
        iconStyle.top = "0";
        iconStyle.width = "100%";
        iconStyle.height = "100%";
        iconStyle.backgroundImage =
          "linear-gradient(rgba(8,10,14,.45), rgba(8,10,14,.45)), url(" + JSON.stringify(url) + ")";
        iconStyle.backgroundSize = "cover";
        iconStyle.backgroundPosition = "center";
        var logo = h("div", { style: {
          position: "absolute", left: "5%", top: "7%", width: "90%", height: "70%",
          backgroundImage: "url(" + JSON.stringify(url) + ")",
          backgroundSize: "contain", backgroundPosition: "center",
          backgroundRepeat: "no-repeat", pointerEvents: "none"
        } }, []);
        kids.splice(1, 0, logo);
        if (focused) {
          labelStyle.left = "0";
          labelStyle.width = "100%";
          labelStyle.backgroundImage =
            "linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(10,12,18,.78) 100%)";
          labelStyle.color = "#fff";
          labelStyle.textShadow = "0 1px 4px rgba(0,0,0,.85)";
        } else {
          labelStyle.display = "none";
        }
      }
      return vnode;
    };

    return component;
  };

  root.AlvidaaFreeMyTVTileIcons = { probe: probe, coverable: coverable, probed: probed };
}(self));
