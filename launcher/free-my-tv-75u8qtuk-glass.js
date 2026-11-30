/* Glass menu buttons for the 75U8QTUK Free My TV native Home.
 *
 * Loads after the app-order patch, before the Russian locale. Pure style
 * post-processing of the rendered vnode tree: no behaviour, storage or key
 * handling changes, no animation, no network.
 *
 * What it repaints:
 *   - the five top tab buttons (Home / All apps / Inputs / TV Settings /
 *     Preferences), identified by their geometry row at y = 172 * scale;
 *   - the wide menu rows in Preferences and About (width = 1000 * scale).
 *
 * Unfocused buttons become dark translucent glass: rgba(16,18,26,.58) with a
 * soft vertical highlight gradient, hairline rgba(255,255,255,.16) border,
 * off-white text and a static drop shadow — readable over any wallpaper,
 * light or dark theme alike. Focused buttons keep the stock high-contrast
 * look (solid #F5F5F7, dark text, 3px #79a9ff border) plus a slightly
 * stronger glow so the focus position reads from the sofa.
 *
 * App tiles are matched by the same button() helper but sit at other
 * coordinates, so they are untouched; the icon patch keeps full control of
 * their children.
 */
(function (root) {
  "use strict";
  var base = root.AlvidaaFreeMyTV;
  if (typeof base !== "function") throw new Error("75U8QTUK native frontend is required");

  var GLASS_BG = "rgba(16,18,26,.58)";
  var GLASS_GRADIENT =
    "linear-gradient(165deg, rgba(255,255,255,.13) 0%, rgba(255,255,255,.04) 42%, rgba(0,0,0,.22) 100%)";
  var GLASS_BORDER = "rgba(255,255,255,.16)";
  var GLASS_TEXT = "#F5F5F7";
  var GLASS_SHADOW = "0 4px 18px rgba(0,0,0,.35)";
  var FOCUS_SHADOW = "0 6px 26px rgba(121,169,255,.45)";

  function glass(style, scale) {
    style.backgroundColor = GLASS_BG;
    style.backgroundImage = GLASS_GRADIENT;
    style.color = GLASS_TEXT;
    style.border = scale + "px solid " + GLASS_BORDER;
    style.boxShadow = GLASS_SHADOW;
  }

  root.AlvidaaFreeMyTV = function (sdk) {
    var component = base(sdk);

    var originalRender = component.render;
    component.render = function (h) {
      var vnode = originalRender.call(this, h);
      var children = vnode && vnode.children;
      if (!Array.isArray(children)) return vnode;
      var scale = (this.width || 1920) / 1920;
      var tabTop = Math.round(172 * scale) + "px";
      var rowWidth = Math.round(1000 * scale) + "px";
      // The About screen's Back button is a tile-sized button at (76, 720).
      var backTop = Math.round(720 * scale) + "px";
      var backLeft = Math.round(76 * scale) + "px";
      for (var i = 0; i < children.length; i++) {
        var node = children[i];
        var attrs = node && node.data && node.data.attrs;
        var style = node && node.data && node.data.style;
        if (!attrs || attrs.role !== "button" || !style) continue;
        var isTab = style.top === tabTop;
        var isRow = style.width === rowWidth;
        var isBack = style.top === backTop && style.left === backLeft;
        if (!isTab && !isRow && !isBack) continue;
        var focused = typeof style.border === "string" && style.border.indexOf("#79a9ff") >= 0;
        if (focused) {
          style.boxShadow = FOCUS_SHADOW;
        } else {
          glass(style, Math.max(1, Math.round(scale)));
        }
      }
      return vnode;
    };

    return component;
  };

  root.AlvidaaFreeMyTVGlass = { GLASS_BG: GLASS_BG, FOCUS_SHADOW: FOCUS_SHADOW };
}(self));
