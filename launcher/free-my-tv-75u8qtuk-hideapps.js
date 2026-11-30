/* Hide-apps checklist for the 75U8QTUK Free My TV native Home.
 *
 * Loads after the app-order patch, before the glass patch and the Russian
 * locale. Pure launcher-layer hiding: no packages are touched, Appinfo.json
 * stays intact, hidden apps still exist for the rest of the system.
 *
 *   - Preferences row "Hide apps" (index 10) opens a checklist over all apps
 *     (inputs are never listed and cannot be hidden). Arrows navigate the
 *     grid, OK toggles hiding, Back returns to Preferences. Hidden apps are
 *     marked with a "✗ " prefix; the mode is also the way back — hidden apps
 *     stay listed there and OK brings them back;
 *   - hiddenApps persists in the shared sdk.storage prefs object
 *     (alvidaa.freeMyTV). The inner save() rewrites only its known fields, so
 *     this wrapper re-adds hiddenApps after every save, same pattern as
 *     iconsMode/appsOrder;
 *   - hiding applies to the Home dock (favorites and recent modes) and to the
 *     All apps grid; merged input tiles are kept. The reorder-all view still
 *     lists hidden apps so the manual order stays stable, and Manage shelf is
 *     untouched;
 *   - guards: the last visible app cannot be hidden (status message explains
 *     why), and TV Settings/Preferences are top-tab entries, never app tiles,
 *     so the way back can never be hidden. Apps installed later are not in
 *     hiddenApps and are visible by default.
 */
(function (root) {
  "use strict";
  var base = root.AlvidaaFreeMyTV;
  if (typeof base !== "function") throw new Error("75U8QTUK native frontend is required");

  var KEY = "alvidaa.freeMyTV";
  var HEADER = "Hide apps · OK toggles · Back saves";

  function appId(app) { return String(app.appId); }
  function isInput(item) { return !!(item && item.__alvidaaSource); }
  function hiddenList(vm) { return Array.isArray(vm.hiddenApps) ? vm.hiddenApps : []; }
  function isHidden(vm, app) { return hiddenList(vm).indexOf(appId(app)) >= 0; }

  root.AlvidaaFreeMyTV = function (sdk) {
    var component = base(sdk);
    var methods = component.methods;
    var keys = sdk.key.KEYMAP;

    function prefs() {
      try {
        var value = sdk.storage.get(KEY);
        if (typeof value === "string") value = JSON.parse(value);
        return value && typeof value === "object" ? value : {};
      } catch (_) { return {}; }
    }

    var originalData = component.data;
    component.data = function () {
      var state = originalData.call(this);
      var saved = prefs().hiddenApps;
      state.hiddenApps = Array.isArray(saved) ? saved.map(String) : [];
      return state;
    };

    var originalSave = methods.save;
    methods.save = function () {
      originalSave.call(this);
      try {
        var value = sdk.storage.get(KEY);
        if (typeof value === "string") value = JSON.parse(value);
        value = value && typeof value === "object" ? value : {};
        value.hiddenApps = hiddenList(this);
        sdk.storage.set(KEY, value);
      } catch (_) { return undefined; }
    };

    var originalList = methods.list;
    methods.list = function () {
      if (this.view === "hideapps") {
        var vm = this;
        return this.apps.map(function (app) {
          return isHidden(vm, app)
            ? Object.assign({}, app, { appName: "✗ " + app.appName })
            : app;
        });
      }
      var items = originalList.call(this);
      if (this.view === "prefs") {
        items.push("Hide apps");
        return items;
      }
      if (this.view === "apps" || this.view === "home") {
        var hidden = hiddenList(this);
        if (!hidden.length) return items;
        return items.filter(function (item) {
          return !item || typeof item !== "object" || item.appId == null ||
            isInput(item) || hidden.indexOf(String(item.appId)) < 0;
        });
      }
      return items;
    };

    var originalSelect = methods.select;
    methods.select = function () {
      if (this.zone === "shelf" && this.view === "prefs" && this.index === 10) {
        this.show("hideapps");
        return;
      }
      if (this.view === "hideapps") {
        var item = this.list()[this.index];
        if (!item || item.appId == null) return;
        var key = String(item.appId);
        var hidden = hiddenList(this).slice();
        var at = hidden.indexOf(key);
        if (at >= 0) {
          hidden.splice(at, 1);
        } else {
          var visible = this.apps.filter(function (app) {
            return hidden.indexOf(appId(app)) < 0;
          }).length;
          if (visible <= 1) {
            this.status = "Cannot hide the last visible app";
            return;
          }
          hidden.push(key);
        }
        this.hiddenApps = hidden;
        this.save();
        return;
      }
      return originalSelect.call(this);
    };

    var originalHandleKey = methods.handleKey;
    methods.handleKey = function (code) {
      if (this.view === "hideapps") {
        if (code === keys.BACK || code === keys.RETURN) { this.show("prefs"); return true; }
        if (code === keys.ENTER) { this.select(); return true; }
        if (code === keys.UP) {
          if (this.index >= 6) this.index -= 6;
          else { this.zone = "top"; this.index = 0; }
        } else if (code === keys.DOWN) this.index += 6;
        else if (code === keys.LEFT) this.index--;
        else if (code === keys.RIGHT) this.index++;
        else return false;
        this.clamp();
        return true;
      }
      return originalHandleKey.call(this, code);
    };

    // The grid header map does not know this view; fill the empty header node.
    var originalRender = component.render;
    component.render = function (h) {
      var vnode = originalRender.call(this, h);
      if (this.view !== "hideapps") return vnode;
      var children = vnode && vnode.children;
      if (!Array.isArray(children)) return vnode;
      var scale = (this.width || 1920) / 1920;
      var left = Math.round(76 * scale) + "px";
      var top = Math.round(270 * scale) + "px";
      for (var i = 0; i < children.length; i++) {
        var node = children[i];
        var style = node && node.data && node.data.style;
        if (style && style.left === left && style.top === top &&
            Array.isArray(node.children) && node.children.length === 1 &&
            node.children[0] === "") {
          node.children[0] = HEADER;
          break;
        }
      }
      return vnode;
    };

    return component;
  };
}(self));
