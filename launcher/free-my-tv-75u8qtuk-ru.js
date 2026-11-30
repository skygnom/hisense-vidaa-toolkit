/* Russian locale for the 75U8QTUK Free My TV native Home.
 *
 * Loads last, after free-my-tv-native-75u8qtuk.js (and the optional
 * wallpaper extension). Translates every visible string of the shared
 * frontend and the 75U8QTUK overrides without touching behaviour:
 *
 *   - methods.list: preference rows are translated after they are built,
 *     so all index-based select() logic (theme, shelf, wallpaper, about)
 *     keeps working unchanged;
 *   - render: the vnode tree is walked and string children / aria-labels
 *     are translated, covering the header, tab bar, hints, About screen,
 *     the status line and the English toDateString() date;
 *   - announce: TTS speaks the same Russian labels.
 *
 * Dynamic values are handled by patterns: "Theme: dark", "Wallpaper: Dusk",
 * "Native · 12 apps · 3 inputs" (Russian plural rules), "Action failed: …",
 * "Could not save preferences: …" and the " · MOVING" status suffix.
 *
 * Known limitation: exact-match translation applies to any string, so an
 * app literally named like a UI label ("Home", "Inputs", "Back") would be
 * displayed translated. No stock VIDAA app uses those names.
 *
 * Storage format and keys are unchanged; the prefs JSON stays compatible
 * with the English build in both directions.
 */
(function (root) {
  "use strict";
  var base = root.AlvidaaFreeMyTV;
  if (typeof base !== "function") throw new Error("75U8QTUK native frontend is required");

  var EXACT = {
    "For You": "Для вас",
    "Home": "Домой",
    "All apps": "Все приложения",
    "All": "Все",
    "Inputs": "Входы",
    "TV Settings": "Настройки ТВ",
    "Preferences": "Параметры",
    "Manage shelf": "Управление полкой",
    "Reorder shelf": "Порядок на полке",
    "Refresh apps & inputs": "Обновить приложения и входы",
    "About / licenses": "О программе и лицензиях",
    "Back": "Назад",
    "Starting native services…": "Запуск нативных служб…",
    "Waiting for TV data…": "Ожидание данных ТВ…",
    "Your apps. Your TV. No feeds, no ads.": "Ваши приложения. Ваш телевизор. Без лент и рекламы.",
    "OK picks up / drops an app · Left / Right moves it":
      "OK — взять или поставить приложение · Влево и Вправо — переместить",
    "Manage shelf · OK adds/removes a favorite":
      "Полка · OK добавляет или убирает из избранного",
    "Launcher preferences": "Настройки лаунчера",
    "Nothing here yet · All apps and TV Settings remain above":
      "Пока пусто · Все приложения и настройки ТВ доступны выше",
    "Free My TV · native VIDAA port": "Free My TV · нативный порт для VIDAA",
    "Design: felipericardo/tv-launcher · f2d984c · MIT":
      "Дизайн: felipericardo/tv-launcher · f2d984c · MIT",
    "Native integration: alvidaa · vendor TV Settings and remote handlers retained":
      "Нативная интеграция: alvidaa · штатные настройки ТВ и обработчики пульта сохранены",
    "No extra launcher server. Original vendor services remain.":
      "Отдельный сервер лаунчера не нужен. Штатные службы вендора сохранены.",
    "MIT license and upstream attribution accompany the source and TV bundle.":
      "Лицензия MIT и указание авторства прилагаются к исходному коду и сборке для ТВ.",
    "None": "Нет",
    "Dusk": "Сумерки",
    "Ocean": "Океан",
    "Ember": "Угли",
    "Aurora": "Аврора",
    "Nordic Fjord": "Северный фьорд",
    "Obsidian Waves": "Обсидиановые волны",
    "Midnight Nebula": "Полуночная туманность",
    "Copper Dusk": "Медные сумерки",
    "Aurora Veil": "Полярное сияние",
    "Midnight Ridge": "Полуночный хребет",
    "Icons: full tile": "Значки: во всю плитку",
    "Icons: normal": "Значки: обычные",
    "Reorder all apps": "Расставить приложения",
    "Apps order: custom (OK resets)": "Свой порядок: вкл · OK — сброс",
    "Apps order: default": "Свой порядок: выкл",
    "Home shelf: favorites": "Домашняя полка: избранное",
    "Home shelf: recent": "Домашняя полка: недавние",
    "Hide apps": "Скрыть приложения",
    "Hide apps · OK toggles · Back saves":
      "Скрытие приложений · OK — скрыть или вернуть · Back — готово",
    "Cannot hide the last visible app": "Нельзя скрыть последнее видимое приложение",
    "Yandex Music: install": "Яндекс Музыка: установить",
    "Yandex Music: installed": "Яндекс Музыка: установлена",
    "Yandex Music: failed — retry": "Яндекс Музыка: ошибка — повторить",
    "Yandex Music installed": "Яндекс Музыка установлена",
    "Yandex Music install failed: not in app list":
      "Яндекс Музыка: не появилась в списке приложений",
    "Yandex Music: install requested…": "Яндекс Музыка: установка запрошена…",
    "Slideshow: off": "Слайд-шоу: выкл",
    "Slideshow: 10 min": "Слайд-шоу: 10 минут",
    "Night City": "Ночной город",
    "Lake Sunset": "Закат на озере",
    "Harbor Boats": "Лодки в гавани",
    "Mountain Lake": "Горное озеро",
    "Sunset Sail": "Парус на закате",
    "Van Gogh Field": "Поле в стиле Ван Гога",
    "Moonlit River": "Лунная река",
    "Bogatyri": "Богатыри"
  };
  var THEMES = { auto: "авто", dark: "тёмная", light: "светлая" };
  var DAYS = { Mon: "Пн", Tue: "Вт", Wed: "Ср", Thu: "Чт", Fri: "Пт", Sat: "Сб", Sun: "Вс" };
  var MONTHS = {
    Jan: "января", Feb: "февраля", Mar: "марта", Apr: "апреля", May: "мая",
    Jun: "июня", Jul: "июля", Aug: "августа", Sep: "сентября", Oct: "октября",
    Nov: "ноября", Dec: "декабря"
  };

  function plural(n, one, few, many) {
    var mod10 = n % 10, mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function translate(value) {
    if (typeof value !== "string" || !value) return value;
    var match;
    if (Object.prototype.hasOwnProperty.call(EXACT, value)) return EXACT[value];
    var moving = / · MOVING$/;
    if (moving.test(value)) {
      return translate(value.replace(moving, "")) + " · ПЕРЕМЕЩЕНИЕ";
    }
    match = value.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}) (\d{4})$/);
    if (match) return DAYS[match[1]] + ", " + Number(match[3]) + " " + MONTHS[match[2]] + " " + match[4];
    match = value.match(/^Theme: (auto|dark|light)$/);
    if (match) return "Тема: " + THEMES[match[1]];
    match = value.match(/^Wallpaper: (.+)$/);
    if (match) return "Обои: " + translate(match[1]);
    match = value.match(/^Native · (\d+) apps · (\d+) inputs$/);
    if (match) {
      var apps = Number(match[1]), inputs = Number(match[2]);
      return "Нативно · " + apps + " " + plural(apps, "приложение", "приложения", "приложений") +
        " · " + inputs + " " + plural(inputs, "вход", "входа", "входов");
    }
    match = value.match(/^Action failed: (.*)$/);
    if (match) return "Не удалось выполнить: " + match[1];
    match = value.match(/^Could not save preferences: (.*)$/);
    if (match) return "Не удалось сохранить настройки: " + match[1];
    return value;
  }

  function walk(node) {
    if (!node || typeof node !== "object") return;
    var attrs = node.data && node.data.attrs;
    if (attrs && typeof attrs["aria-label"] === "string") {
      attrs["aria-label"] = translate(attrs["aria-label"]);
    }
    var children = node.children;
    if (typeof children === "string") { node.children = translate(children); return; }
    if (!Array.isArray(children)) {
      if (typeof node.text === "string") node.text = translate(node.text);
      return;
    }
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (typeof child === "string") children[i] = translate(child);
      else walk(child);
    }
  }

  root.AlvidaaFreeMyTV = function (sdk) {
    var component = base(sdk);
    var methods = component.methods;

    var originalList = methods.list;
    methods.list = function () {
      return originalList.call(this).map(function (item) {
        return typeof item === "string" ? translate(item) : item;
      });
    };

    // TTS: same label resolution as the shared frontend, Russian wording.
    methods.announce = function () {
      try {
        if (!sdk.tts || !sdk.tts.isEnable() || !sdk.router.isCurrentPathEqualTo("/Launcher")) return;
        var item = this.zone === "top"
          ? ["Домой", "Все приложения", "Входы", "Настройки ТВ", "Параметры"][this.index]
          : this.list()[this.index];
        var label = typeof item === "string" ? item :
          item && (this.view === "inputs" ? this.sourceName(item) : item.appName);
        if (label) sdk.tts.speak((this.moving ? "Перемещение: " : "") + label);
      } catch (_) { return undefined; }
    };

    var originalRender = component.render;
    component.render = function (h) {
      var vnode = originalRender.call(this, h);
      walk(vnode);
      return vnode;
    };

    return component;
  };

  root.AlvidaaFreeMyTVRu = { translate: translate };
}(self));
