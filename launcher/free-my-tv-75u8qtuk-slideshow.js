/* Wallpaper slideshow for the 75U8QTUK Free My TV native Home.
 *
 * Loads after the prefs-paging fix, before the glass patch and the Russian
 * locale. Default OFF. Preferences row "Slideshow: off / 10 min" (index 10).
 *
 * V5.3.2: the slideshow rotates the owner-selected set of 8 photos, now
 * inlined as data URIs (the file:// approach was dropped after the V5.3.1 TV
 * test — SystemUI would not paint those URLs). Manual wallpaper selection
 * keeps all 19 positions. If the selected set is not inlined, the slideshow
 * falls back to the old gradient+inlined cycle, so it never drives the
 * background blind.
 *
 * Budget and lifecycle discipline (owner constraints):
 *   - at most two timers exist at any moment (the cycle timer and, during a
 *     switch, one 400 ms fade timer); both are plain setTimeout, cleared by
 *     _slideStop; no setInterval, no per-frame work, no network;
 *   - one image decode at a time: the next candidate is probed/decoded once
 *     per cycle (files are 2-6K, up to 10 MB — never two at once);
 *   - a file that fails to decode is skipped for the rest of the session and
 *     the cycle moves on — a missing file never leaves a faded-out or black
 *     screen; if every candidate fails, the current wallpaper stays;
 *   - the timer runs only while the launcher is active and visible: it stops
 *     on deactivated/beforeDestroy, on visibilitychange to hidden, and when
 *     an app launch is dispatched from Home/All apps; activated/mounted
 *     restart it when the user comes back;
 *   - editing screens (prefs/reorder/edit/hideapps/about) and an active
 *     reorder drag skip the cycle: the tick reschedules without changing the
 *     wallpaper;
 *   - manual OK on the Wallpaper row still works and restarts the countdown;
 *     manual picks are instant (no fade flag).
 *
 * Persistence: slideshow lives in the shared prefs object; the inner save()
 * rewrites only its known fields, so this wrapper re-adds slideshow after
 * every save, same pattern as the other patches.
 */
(function (root) {
  "use strict";
  var base = root.AlvidaaFreeMyTV;
  if (typeof base !== "function") throw new Error("75U8QTUK native frontend is required");

  var KEY = "alvidaa.freeMyTV";
  var SLIDE_MS = 10 * 60 * 1000;
  var FADE_MS = 400;
  var EDIT_VIEWS = ["prefs", "reorder", "edit", "hideapps", "about"];

  // Session-scoped set of file wallpapers that failed to decode.
  var failedFiles = {};

  function cycle() {
    var files = root.AlvidaaFmtvFileWallpapers || [];
    if (files.length) return files;
    return root.AlvidaaFmtvWallpaperCycle || ["none"];
  }
  function candidateAt(wallpaper, skips) {
    var list = cycle();
    var at = list.indexOf(wallpaper);
    return list[(at + 1 + skips) % list.length];
  }
  function isInput(item) { return !!(item && item.__alvidaaSource); }

  // Probe = one decode of the candidate. Inlined data URIs are decoded too:
  // a corrupt entry is skipped exactly like a failing file was. Gradients
  // and "none" need no decode. Without Image the bundled art is trusted.
  function probe(id, cb) {
    if (failedFiles[id]) { cb(false); return; }
    var inlined = root.AlvidaaFmtvWallpapers || {};
    var url = inlined[id];
    if (typeof url !== "string") { cb(true); return; }
    if (typeof root.Image !== "function") { cb(true); return; }
    try {
      var img = new root.Image();
      img.onload = function () { cb(true); };
      img.onerror = function () { failedFiles[id] = true; cb(false); };
      img.src = url;
    } catch (_) { cb(false); }
  }

  root.AlvidaaFreeMyTV = function (sdk) {
    var component = base(sdk);
    var methods = component.methods;

    function prefs() {
      try {
        var value = sdk.storage.get(KEY);
        if (typeof value === "string") value = JSON.parse(value);
        return value && typeof value === "object" ? value : {};
      } catch (_) { return {}; }
    }

    function preloadNext(vm) {
      var candidate = candidateAt(vm.wallpaper, 0);
      if (vm._preloadedFor === candidate) return; // one decode per cycle
      probe(candidate, function (ok) { if (ok) vm._preloadedFor = candidate; });
    }

    function advance(vm, skips) {
      if (skips >= cycle().length) { // every candidate failed: keep current
        vm._slideStart();
        return;
      }
      var candidate = candidateAt(vm.wallpaper, skips);
      var done = function (ok) {
        if (!ok) { advance(vm, skips + 1); return; }
        vm.fadeOut = true;
        vm._fadeTimer = root.setTimeout(function () {
          vm._fadeTimer = null;
          vm.wallpaper = candidate;
          vm.save();
          vm.fadeOut = false;
          preloadNext(vm);
          vm._slideStart();
        }, FADE_MS);
      };
      // The preloaded candidate was already decoded this cycle — no second probe.
      if (vm._preloadedFor === candidate && !failedFiles[candidate]) done(true);
      else probe(candidate, done);
    }

    methods._slideStop = function () {
      if (this._slideTimer) { root.clearTimeout(this._slideTimer); this._slideTimer = null; }
      if (this._fadeTimer) { root.clearTimeout(this._fadeTimer); this._fadeTimer = null; }
    };

    methods._slideStart = function () {
      if (this._slideTimer || this.slideshow !== "10min") return;
      var vm = this;
      preloadNext(vm);
      this._slideTimer = root.setTimeout(function () {
        vm._slideTimer = null;
        vm._slideTick();
      }, SLIDE_MS);
    };

    methods._slideRestart = function () {
      this._slideStop();
      this._slideStart();
    };

    methods._slideTick = function () {
      if (this.slideshow !== "10min") return;
      if (EDIT_VIEWS.indexOf(this.view) >= 0 || this.moving) {
        this._slideStart(); // skip this cycle, never edit under the user
        return;
      }
      advance(this, 0);
    };

    var originalData = component.data;
    component.data = function () {
      var state = originalData.call(this);
      state.slideshow = prefs().slideshow === "10min" ? "10min" : "off";
      state.fadeOut = false;
      return state;
    };

    var originalSave = methods.save;
    methods.save = function () {
      originalSave.call(this);
      try {
        var value = sdk.storage.get(KEY);
        if (typeof value === "string") value = JSON.parse(value);
        value = value && typeof value === "object" ? value : {};
        if (value.slideshow === this.slideshow) return;
        value.slideshow = this.slideshow;
        sdk.storage.set(KEY, value);
      } catch (_) { return undefined; }
    };

    var originalList = methods.list;
    methods.list = function () {
      var items = originalList.call(this);
      if (this.view === "prefs") {
        items.push("Slideshow: " + (this.slideshow === "10min" ? "10 min" : "off"));
      }
      return items;
    };

    var originalSelect = methods.select;
    methods.select = function () {
      if (this.zone === "shelf" && this.view === "prefs") {
        if (this.index === 10) {
          this.slideshow = this.slideshow === "10min" ? "off" : "10min";
          this.save();
          if (this.slideshow === "10min") this._slideStart(); else this._slideStop();
          return;
        }
        if (this.index === 4) {
          var result = originalSelect.call(this); // manual wallpaper pick
          this._slideRestart();                   // countdown starts over
          return result;
        }
      }
      if (this.zone === "shelf" && (this.view === "home" || this.view === "apps")) {
        var item = this.list()[this.index];
        if (item && typeof item === "object" && item.appId != null && !isInput(item)) {
          this._slideStop(); // app launch: stop until the launcher reactivates
        }
      }
      return originalSelect.call(this);
    };

    // Lifecycle: run only while the launcher is active and visible.
    ["mounted", "activated"].forEach(function (hook) {
      var original = component[hook];
      component[hook] = function () {
        if (original) original.call(this);
        this._slideStart();
      };
    });
    ["deactivated", "beforeDestroy"].forEach(function (hook) {
      var original = component[hook];
      component[hook] = function () {
        if (original) original.call(this);
        this._slideStop();
      };
    });
    var originalStart = methods.start;
    methods.start = function () {
      originalStart.call(this);
      if (root.document && typeof root.document.addEventListener === "function" &&
          !this._slideVis) {
        var vm = this;
        this._slideVis = function () {
          if (root.document.hidden) vm._slideStop(); else vm._slideStart();
        };
        root.document.addEventListener("visibilitychange", this._slideVis);
      }
    };
    var originalStop = methods.stop;
    methods.stop = function () {
      this._slideStop();
      if (root.document && typeof root.document.removeEventListener === "function" &&
          this._slideVis) {
        root.document.removeEventListener("visibilitychange", this._slideVis);
        this._slideVis = null;
      }
      originalStop.call(this);
    };

    // Fade: restyle the single full-screen wallpaper overlay (gradient or
    // image), identified at the vnode root by geometry, never a tile child.
    var originalRender = component.render;
    component.render = function (h) {
      var vnode = originalRender.call(this, h);
      var children = vnode && vnode.children;
      if (!Array.isArray(children)) return vnode;
      for (var i = 0; i < children.length; i++) {
        var style = children[i] && children[i].data && children[i].data.style;
        if (style && style.position === "absolute" &&
            (style.left === "0" || style.left === "0px") &&
            style.width === "100%" && style.height === "100%" &&
            style.backgroundImage && style.pointerEvents === "none") {
          style.transition = "opacity .4s ease";
          style.opacity = this.fadeOut ? "0" : "1";
        }
      }
      return vnode;
    };

    return component;
  };

  root.AlvidaaFreeMyTVSlideshow = {
    SLIDE_MS: SLIDE_MS, FADE_MS: FADE_MS, failedFiles: failedFiles
  };
}(self));
