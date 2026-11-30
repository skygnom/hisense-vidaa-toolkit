/* Preferences paging fix for the 75U8QTUK Free My TV native Home.
 *
 * Root cause: the shared frontend pages lists as
 *   start = floor(index / (shelf ? 8 : 18)) * (shelf ? 8 : 18)
 * but then renders prefs rows as items.slice(start, start + 6). For prefs the
 * window divisor is 18 while the visible page is 6, so once the menu grew
 * past six rows (wallpaper, icons, app order, shelf mode) focus on rows 6-9
 * still rendered rows 0-5: the second page was unreachable on TV.
 *
 * This patch re-renders the prefs rows after the base render: it replaces the
 * six row vnodes with the six rows of the page that actually contains the
 * focus (floor(index / 6) * 6), preserving the stock geometry (76 /
 * 340+i*100 / 1000x76), the stock button styling (theme ink, focus border)
 * and the click handlers, and drops leftover row nodes on a short last page.
 * A static "page x/y" marker appears next to the header when the menu spans
 * more than one page. No behaviour, storage or navigation changes: handleKey
 * already walks the full list, only the render window was wrong.
 *
 * Loads after the app-order patch, before the glass patch (glass restyles the
 * rebuilt rows by the same geometry) and the Russian locale (translates the
 * rebuilt labels like any other).
 */
(function (root) {
  "use strict";
  var base = root.AlvidaaFreeMyTV;
  if (typeof base !== "function") throw new Error("75U8QTUK native frontend is required");

  var PAGE = 6;

  root.AlvidaaFreeMyTV = function (sdk) {
    var component = base(sdk);

    var originalRender = component.render;
    component.render = function (h) {
      var vnode = originalRender.call(this, h);
      if (this.view !== "prefs") return vnode;
      var children = vnode && vnode.children;
      if (!Array.isArray(children)) return vnode;

      var vm = this;
      var scale = (this.width || 1920) / 1920;
      function px(value) { return Math.round(value * scale) + "px"; }
      var rowWidth = px(1000);

      // The stock prefs rows, in render order.
      var slots = [];
      for (var i = 0; i < children.length; i++) {
        var node = children[i];
        var attrs = node && node.data && node.data.attrs;
        var style = node && node.data && node.data.style;
        if (attrs && attrs.role === "button" && style && style.width === rowWidth) {
          slots.push(i);
        }
      }
      if (!slots.length) return vnode;

      var items = this.list();
      var start = Math.floor(this.index / PAGE) * PAGE;
      var dark = this.theme === "dark" ||
        (this.theme === "auto" && (this.now.getHours() >= 18 || this.now.getHours() < 7));
      var ink = dark ? "#F5F5F7" : "#1D1D1F";

      for (var slot = 0; slot < slots.length; slot++) {
        var itemIndex = start + slot;
        var at = slots[slot];
        if (itemIndex >= items.length) {
          children[at] = null; // short last page: drop the leftover row
          continue;
        }
        var label = typeof items[itemIndex] === "string" ? items[itemIndex] : "";
        var focused = vm.zone === "shelf" && vm.index === itemIndex;
        (function (index) {
          children[at] = h("div", {
            attrs: { role: "button", "aria-label": label, tabindex: focused ? "0" : "-1" },
            style: {
              position: "absolute", left: px(76), top: px(340 + slot * 100),
              width: rowWidth, height: px(76),
              borderRadius: px(22),
              backgroundColor: focused ? "#F5F5F7" : dark ? "#28282c" : "#e2e2e7",
              color: focused ? "#1D1D1F" : ink,
              border: (focused ? 3 : 1) * scale + "px solid " +
                (focused ? "#79a9ff" : dark ? "#44444a" : "#d1d1d6"),
              fontSize: px(28), overflow: "hidden", textAlign: "center",
              lineHeight: px(76)
            },
            on: { click: function () { vm.zone = "shelf"; vm.index = index; vm.select(); } }
          }, [label]);
        })(itemIndex);
      }
      while (children.indexOf(null) >= 0) children.splice(children.indexOf(null), 1);

      var pages = Math.ceil(items.length / PAGE);
      if (pages > 1) {
        children.push(h("div", { style: {
          position: "absolute", left: px(1740), top: px(280),
          fontSize: px(24), color: dark ? "#a5a5ad" : "#6E6E73"
        } }, [(start / PAGE + 1) + "/" + pages]));
      }
      return vnode;
    };

    return component;
  };
}(self));
