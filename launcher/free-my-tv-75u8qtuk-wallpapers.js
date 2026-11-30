/* Static image wallpapers for the 75U8QTUK Free My TV native Home.
 *
 * The stock 75U8QTUK frontend already ships a CSS-gradient wallpaper picker
 * (Preferences row 5). This patch extends the same row with the curated
 * 1920x1080 JPEGs from the alvidaa launcher-host input-art set, inlined at
 * build time as data URIs in self.AlvidaaFmtvWallpapers.
 *
 * Budget notes (owner constraint: no moving wallpapers):
 *   - static only: one image decode at first paint, then a cached texture;
 *     no animation, no timers, no canvas, no per-frame work;
 *   - no network and no files on the TV: the image travels inside the
 *     bundle as a data URI, exactly like the native-alvidaa builds do;
 *   - entries whose data URI is missing are skipped, so a build without
 *     inlined art degrades to the original gradient-only picker.
 *
 * Storage format is unchanged: sdk.storage key "alvidaa.freeMyTV",
 * field `wallpaper` holds the id. English builds read it the same way.
 */
(function (root) {
  "use strict";
  var base = root.AlvidaaFreeMyTV;
  if (typeof base !== "function") throw new Error("75U8QTUK native frontend is required");

  var GRADIENT_IDS = ["none", "dusk", "ocean", "ember", "aurora"];
  /* The owner-selected 8 photos are inlined as data URIs at build time
   * (original bytes, verified against the manifest by the builder and the
   * test). The file:// approach (V5.3/V5.3.1) was dropped after the TV test:
   * the SystemUI renderer does not paint those file URLs. Data URIs are the
   * proven path — fjord/waves/nebula/… have painted fine since V2. */
  var IMAGE_WALLPAPERS = [
    { id: "fjord", label: "Nordic Fjord" },
    { id: "waves", label: "Obsidian Waves" },
    { id: "nebula", label: "Midnight Nebula" },
    { id: "copper", label: "Copper Dusk" },
    { id: "veil", label: "Aurora Veil" },
    { id: "ridge", label: "Midnight Ridge" },
    { id: "night-city", label: "Night City" },
    { id: "lake-sunset", label: "Lake Sunset" },
    { id: "harbor-boats", label: "Harbor Boats" },
    { id: "mountain-lake", label: "Mountain Lake" },
    { id: "sunset-sail", label: "Sunset Sail" },
    { id: "van-gogh-field", label: "Van Gogh Field" },
    { id: "moonlit-river", label: "Moonlit River" },
    { id: "bogatyri", label: "Bogatyri" }
  ];
  // The slideshow rotates the owner-selected 8 by default (when inlined).
  var SLIDESHOW_IDS = IMAGE_WALLPAPERS.slice(6).map(function (entry) { return entry.id; });
  var LABELS = {
    none: "None", dusk: "Dusk", ocean: "Ocean", ember: "Ember", aurora: "Aurora",
    fjord: "Nordic Fjord", waves: "Obsidian Waves",
    nebula: "Midnight Nebula", copper: "Copper Dusk", veil: "Aurora Veil",
    ridge: "Midnight Ridge"
  };
  IMAGE_WALLPAPERS.forEach(function (entry) { LABELS[entry.id] = entry.label; });

  var inlined = root.AlvidaaFmtvWallpapers;
  var images = IMAGE_WALLPAPERS.filter(function (entry) {
    return inlined && typeof inlined[entry.id] === "string" &&
      inlined[entry.id].indexOf("data:image/") === 0;
  });
  var cycle = GRADIENT_IDS.concat(images.map(function (entry) { return entry.id; }));
  root.AlvidaaFmtvWallpaperCycle = cycle;
  root.AlvidaaFmtvFileWallpapers = SLIDESHOW_IDS.filter(function (id) {
    return !!(inlined && typeof inlined[id] === "string");
  });

  function wallpaper(id) {
    for (var i = 0; i < images.length; i++) if (images[i].id === id) return images[i];
    return null;
  }
  function wallpaperUrl(entry) {
    return inlined[entry.id];
  }
  function known(id) { return cycle.indexOf(id) >= 0; }
  function next(id) {
    var at = cycle.indexOf(id);
    return cycle[(at + 1) % cycle.length];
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

    // The inner data() validates the saved id against the gradient-only list;
    // re-validate here so an image id survives.
    var originalData = component.data;
    component.data = function () {
      var state = originalData.call(this);
      var saved = prefs().wallpaper;
      if (typeof saved === "string" && known(saved)) state.wallpaper = saved;
      return state;
    };

    // Row 5 of Preferences cycles the extended list. Takes over completely:
    // the inner cycle would wrap "aurora" back to "none" and skip the images.
    var originalSelect = methods.select;
    methods.select = function () {
      if (this.zone === "shelf" && this.view === "prefs" && this.index === 4) {
        this.wallpaper = next(this.wallpaper);
        this.save();
        if (this._platform && this._platform.refresh) this._platform.refresh();
        return;
      }
      return originalSelect.call(this);
    };

    var originalList = methods.list;
    methods.list = function () {
      var items = originalList.call(this);
      if (this.view === "prefs") {
        items[4] = "Wallpaper: " + (LABELS[this.wallpaper] || LABELS.none);
      }
      return items;
    };

    // Paint only the image entries; the inner render already paints gradients.
    var originalRender = component.render;
    component.render = function (h) {
      var vnode = originalRender.call(this, h);
      var entry = wallpaper(this.wallpaper);
      var children = vnode && vnode.children;
      if (entry && Array.isArray(children)) {
        children.unshift(h("div", { style: {
          position: "absolute", left: "0", top: "0", width: "100%", height: "100%",
          backgroundImage: "url(" + JSON.stringify(wallpaperUrl(entry)) + ")",
          backgroundSize: "cover", backgroundPosition: "center",
          backgroundRepeat: "no-repeat", pointerEvents: "none"
        } }, []));
      }
      return vnode;
    };

    return component;
  };
}(self));
