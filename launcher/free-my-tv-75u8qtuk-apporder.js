/* Manual app ordering + recent-8 shelf mode for the 75U8QTUK Free My TV
 * native Home. Loads after the tile-icons patch, before the Russian locale.
 *
 * Manual order:
 *   - new Preferences row "Reorder all apps" (index 7) opens the familiar
 *     reorder UX (OK picks up / drops, Left/Right moves, Back stops) over the
 *     complete apps list. The scope flag reuses the stock "reorder" view;
 *     "Reorder shelf" (index 3) keeps editing favorites exactly as before;
 *   - the saved order applies to the "All apps" grid; inputs stay merged at
 *     the end; apps installed later append in vendor order;
 *   - row "Apps order: custom (OK resets) / default" (index 8) shows the
 *     current state; OK clears the custom order and restores the vendor one.
 *
 * Recent shelf:
 *   - row "Home shelf: favorites / recent" (index 9) switches the Home dock
 *     to the 8 most recently launched apps. Launch stamps are recorded by
 *     this launcher itself (sdk.storage key "alvidaa.freeMyTV", field
 *     launches: appId -> epoch ms, pruned to the 40 newest) — the same
 *     approach as upstream alvidaa's alvidaa_recent (issue #55). Only apps
 *     launched FROM Free My TV are recorded: voice/hotkey/vendor-overlay
 *     launches are invisible to a web-layer launcher. Until 8 stamps exist
 *     the dock is padded from favorites/vendor order, so Home is never empty;
 *   - there is no system-wide last-launch API on Q0924: the stock launcher's
 *     "recent" rows are cloud content recommendations, not app launches, and
 *     /var/local/apm/app-memory-visitdata.ini is an apm memory-management
 *     artifact with no documented JS bridge. Self-recorded stamps are the
 *     honest source; the limitation is stated, not hidden.
 *
 * Storage: all fields live in the shared prefs object. The inner save()
 * rewrites only {theme, favorites, wallpaper}; the tile-icons wrapper re-adds
 * iconsMode; this wrapper re-adds appsOrder, shelfMode and launches after
 * every save so no setting can erase another.
 */
(function (root) {
  "use strict";
  var base = root.AlvidaaFreeMyTV;
  if (typeof base !== "function") throw new Error("75U8QTUK native frontend is required");

  var KEY = "alvidaa.freeMyTV";
  var MAX_LAUNCHES = 40;
  var RECENT_COUNT = 8;

  function appId(app) { return String(app.appId); }
  function isInput(item) { return !!(item && item.__alvidaaSource); }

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

    function orderedApps(vm) {
      var order = vm.appsOrder;
      if (!Array.isArray(order) || !order.length) return vm.apps;
      var byId = {};
      vm.apps.forEach(function (app) { byId[appId(app)] = app; });
      var out = [], seen = {};
      order.forEach(function (key) {
        if (byId[key] && !seen[key]) { out.push(byId[key]); seen[key] = true; }
      });
      vm.apps.forEach(function (app) {
        if (!seen[appId(app)]) out.push(app);
      });
      return out;
    }

    function launchStamps(vm) {
      if (!vm._launches) {
        var saved = prefs().launches;
        vm._launches = saved && typeof saved === "object" ? saved : {};
      }
      return vm._launches;
    }

    function recordLaunch(vm, app) {
      try {
        var launches = launchStamps(vm);
        var now = Date.now();
        var keys = Object.keys(launches);
        // Same-millisecond launches must still order strictly newest-first.
        var max = 0;
        keys.forEach(function (k) { if (launches[k] > max) max = launches[k]; });
        launches[appId(app)] = now > max ? now : max + 1;
        keys = Object.keys(launches);
        if (keys.length > MAX_LAUNCHES) {
          keys.sort(function (a, b) { return launches[b] - launches[a]; });
          var pruned = {};
          keys.slice(0, MAX_LAUNCHES).forEach(function (k) { pruned[k] = launches[k]; });
          vm._launches = launches = pruned;
        }
        var value = sdk.storage.get(KEY);
        if (typeof value === "string") value = JSON.parse(value);
        value = value && typeof value === "object" ? value : {};
        value.launches = launches;
        sdk.storage.set(KEY, value);
      } catch (_) { return undefined; }
    }

    function recentApps(vm) {
      var stamps = launchStamps(vm);
      var byId = {};
      vm.apps.forEach(function (app) { byId[appId(app)] = app; });
      var out = Object.keys(stamps).filter(function (key) { return byId[key]; })
        .sort(function (a, b) { return stamps[b] - stamps[a]; })
        .slice(0, RECENT_COUNT)
        .map(function (key) { return byId[key]; });
      if (out.length < RECENT_COUNT) {
        var seen = {};
        out.forEach(function (app) { seen[appId(app)] = true; });
        vm.shelf().concat(vm.apps).forEach(function (app) {
          if (out.length < RECENT_COUNT && !seen[appId(app)]) {
            out.push(app);
            seen[appId(app)] = true;
          }
        });
      }
      return out;
    }

    var originalData = component.data;
    component.data = function () {
      var state = originalData.call(this);
      var saved = prefs();
      state.appsOrder = Array.isArray(saved.appsOrder) ? saved.appsOrder.map(String) : null;
      state.shelfMode = saved.shelfMode === "recent" ? "recent" : "favorites";
      state.reorderScope = "shelf";
      return state;
    };

    var originalSave = methods.save;
    methods.save = function () {
      var launches = launchStamps(this);
      originalSave.call(this);
      try {
        var value = sdk.storage.get(KEY);
        if (typeof value === "string") value = JSON.parse(value);
        value = value && typeof value === "object" ? value : {};
        value.appsOrder = this.appsOrder;
        value.shelfMode = this.shelfMode;
        value.launches = launches;
        sdk.storage.set(KEY, value);
      } catch (_) { return undefined; }
    };

    var originalList = methods.list;
    methods.list = function () {
      if (this.view === "reorder" && this.reorderScope === "apps") {
        return orderedApps(this);
      }
      if (this.view === "home" && this.shelfMode === "recent") {
        return recentApps(this);
      }
      var items = originalList.call(this);
      if (this.view === "apps" && Array.isArray(this.appsOrder) && this.appsOrder.length) {
        return orderedApps(this).concat(items.filter(isInput));
      }
      if (this.view === "prefs") {
        items.push("Reorder all apps");
        items.push("Apps order: " +
          (Array.isArray(this.appsOrder) && this.appsOrder.length ? "custom (OK resets)" : "default"));
        items.push("Home shelf: " + this.shelfMode);
      }
      return items;
    };

    var originalSelect = methods.select;
    methods.select = function () {
      if (this.zone === "shelf") {
        if (this.view === "prefs") {
          if (this.index === 3) this.reorderScope = "shelf"; // stock row, delegated below
          else if (this.index === 7) {
            this.reorderScope = "apps";
            this.show("reorder");
            return;
          } else if (this.index === 8) {
            this.appsOrder = null;
            this.save();
            return;
          } else if (this.index === 9) {
            this.shelfMode = this.shelfMode === "recent" ? "favorites" : "recent";
            this.save();
            return;
          }
        }
        if (this.view === "home" || this.view === "apps") {
          var item = this.list()[this.index];
          if (item && typeof item === "object" && item.appId != null && !isInput(item)) {
            recordLaunch(this, item);
          }
        }
      }
      return originalSelect.call(this);
    };

    var originalHandleKey = methods.handleKey;
    methods.handleKey = function (code) {
      if (this.view === "reorder" && this.reorderScope === "apps" && this.moving) {
        var keys = sdk.key.KEYMAP;
        if (code === keys.BACK || code === keys.RETURN || code === keys.ENTER) {
          this.moving = false;
          return true;
        }
        var delta = code === keys.LEFT ? -1 : code === keys.RIGHT ? 1 : 0;
        if (delta) {
          var ids = orderedApps(this).map(appId);
          var to = Math.max(0, Math.min(ids.length - 1, this.index + delta));
          if (ids.length && to !== this.index) {
            var moved = ids.splice(this.index, 1)[0];
            ids.splice(to, 0, moved);
            this.index = to;
            this.appsOrder = ids;
            this.save();
          }
        }
        return true;
      }
      return originalHandleKey.call(this, code);
    };

    return component;
  };
}(self));
