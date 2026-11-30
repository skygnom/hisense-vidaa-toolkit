# Hisense 65U7KQ / VIDAA Q0924 — приглушение подсветки на паузе: разведка и безопасный план

Дата: 2026-11-28. Класс данных: личное устройство, открытые исходники. Сегодня на TV ничего не менялось; все проверки read-only или по локальным копиям. Туннель SSH (127.0.0.1:18008) в момент разведки был неактивен (ПК выключен, окно coder ssh -R закрыто), поэтому живой sysfs-recon перенесён на завтра — см. чек-лист в конце.

## Точный вывод

1. **Штатной VIDAA-настройки «dim-on-pause» нет.** Есть только screensaver (Settings → System → Power and Energy / Advanced Settings → Screensaver) и таймеры выключения/standby. Подтверждено по документации Hisense ([55A6GV user manual](https://assets.hisense-usa.com/assets/ProductDownloads/474/049fe3952c/55A6GV-user-manual.pdf), [Canvas TV Artwork guide](https://www.canvastvartwork.com/guides/hisense-canvas-tv-art)); ни в одном мануале VIDAA функции приглушения при паузе видео не задокументировано. Окончательно можно сверить визуально по меню TV завтра (без изменений).

2. **Управление яркостью/подсветкой — есть подтверждённый путь из веб-приложений Odin.** На этой прошивке (Q0924, стоковый дамп `odin-userjs`) живёт скрипт `tvinfo_client_phoenix.user.js`, создающий `window.vowOS.tvinfo`:
   - `getBrightness()` → sync XHR POST `https://localhost:9888/service/tvinfo` (fallback `http://localhost:9009/service/`), api=`brightness`;
   - `setBrightness(v)` → phoenix://service/tvinfo, method callAPI, api=`setbiz`, `{key:'brightness', value:String(v)}`;
   - механизм `setbiz` принимает произвольный ключ — вероятно, ключ `backlight` (в VIDAA «Подсветка» отдельная настройка от «Яркость») тоже читается/пишется, **но это гипотеза, завтра проверить сначала read**.
   - Файл: `vendor-evidence/sub-youtube/q0924-stock/odin-userjs/tvinfo_client_phoenix.user.js` (строки ~250: setBrightness/getBrightness, ~432: TvInfo_setParam).
   - Дополнительный факт из alvidaa AGENTS.md (соседний тред): phoenix-мост `localhost:9009` без аутентификации и с CORS `*` — значит даже без vowOS userjs может дёргать сервис напрямую XHR-ом. Это запасной путь, если в окне Lampa vowOS не поднимется (в tvinfo.user.js есть guard по `__omi_window_type` и UA).

3. **Состояние паузы глобально недоступно — только по приложениям.**
   - **Lampa / Odin (web) — доступно.** Lampa на этом TV — обычное веб-приложение `http://lampa.mx/` (и lite) в Odin-движке (см. Appinfo-before-cleanup.json). userjs в том же окне видит `<video>` и события `pause/play/seeking`, плюс keydown. Стоковый `videoplayer.user.js` доказывает, что Odin пробрасывает платформенные события `videoPlay/videoPause/videoForward/videoBackward/videoStop` в страницу — значит слой событий рабочий.
   - **YouTube (Cobalt) — недоступно.** Штатный YouTube — нативный Cobalt (`tv.vidaa.app.youtube`, bin/youtube + libcobalt), не Odin-страница; odin-userjs туда не попадают. Подтверждённого пути инъекции на Q0924 нет: TizenTube Cobalt собирается только под Android APK, TubeFree «unfinished», на HU40 Odin останавливал воспроизведение через 44–63 с даже без adblock. YouTube в объём не включаем, универсальность не обещаем.
   - **HDMI/тюнер — недоступно.** У HDMI нет читаемого из userland состояния play/pause (CEC не экспонирован), у живого тюнера «паузы» нет (timeshift — отдельный режим). В объём не включаем.

## Безопасный минимальный вариант на завтра: Lampa-only диагностический userjs

Не root-сервис: сервис снаружи не видит паузу внутри Odin-окна без моста, а userjs работает в контексте страницы, обратим и не требует автозапуска. Root-сервис — опциональная вторая фаза (страховка восстановления при жёстком убийстве окна, см. ниже).

### Файл (готовится на сервере, не на TV): `dim_on_pause.user.js`

```js
// ==UserScript==
// @name dim-on-pause (diagnostic)
// @match *://lampa.mx/*
// @match *://lite.lampa.mx/*
// @run-at document-end
// ==/UserScript==
(function () {
  const CFG = {
    delayMs: 60000,          // 60 с непрерывной паузы
    enabledKey: 'dimmer_enabled',   // localStorage флаг, default '1'
    logBeacon: 'http://<server>:8770/api/recon', // только в диагностической версии
  };
  if (localStorage.getItem(CFG.enabledKey) === '0') return;

  // --- состояние: IDLE -> ARMED -> DIMMED ---
  let state = 'IDLE', timer = null, savedBrightness = null;

  const tvi = () => window.vowOS?.tvinfo;          // основной путь
  // запасной путь: прямой XHR на localhost:9888/service/tvinfo (CORS *)

  function getBright() {
    try { return tvi()?.getBrightness?.() ?? directGet('brightness'); }
    catch (e) { log('getBright err', e); return null; }
  }
  function setBright(v) {   // единственное место записи
    try { tvi()?.setBrightness ? tvi().setBrightness(v) : directSet('brightness', v); }
    catch (e) { log('setBright err', e); }
  }

  function arm()  { if (state !== 'IDLE') return; state = 'ARMED';
                    timer = setTimeout(dim, CFG.delayMs); log('armed'); }
  function disarm(){ if (timer) clearTimeout(timer); timer = null;
                     if (state === 'ARMED') state = 'IDLE'; log('disarm'); }
  function dim() {
    savedBrightness = getBright();
    if (savedBrightness === null) { state = 'IDLE'; return log('no readback, abort'); }
    setBright(0);               // «минимальная» — кандидат 0/1, калибруется в тесте
    state = 'DIMMED'; log('dimmed, saved=' + savedBrightness);
  }
  function restore() {
    if (state !== 'DIMMED') return disarm();
    if (savedBrightness !== null) setBright(savedBrightness);
    state = 'IDLE'; savedBrightness = null; log('restored');
  }

  // --- события ---
  document.addEventListener('pause',  e => { if (e.target.tagName === 'VIDEO') arm(); }, true);
  document.addEventListener('play',   e => { if (e.target.tagName === 'VIDEO') restore(); }, true);
  document.addEventListener('seeking',() => disarm(), true);          // перемотка отменяет таймер
  document.addEventListener('keydown', () => restore(), true);        // любая клавиша будит
  window.addEventListener('pagehide', restore);                       // выход из приложения
  document.addEventListener('visibilitychange', () => { if (document.hidden) restore(); });
  // Back/Home на VIDAA — обычные keydown до закрытия окна; реальные keyCode
  // зафиксировать диагностикой (см. тест T2).
})();
```

Защита от записи на каждом тике: запись только на переходах состояний (максимум 2 записи на цикл dim/restore), таймер один, события `timeupdate` не слушаем. Аварийный откат: любая клавиша/событие play/pagehide восстанавливает сохранённое значение; отключение: `localStorage dimmer_enabled='0'` или удаление файла из userjs-каталога; значение по умолчанию без нашей записи сохранено в `savedBrightness`.

### Псевдокод root-сервиса-страховки (фаза 2, только если диагностика покажет, что pagehide не гарантирован)

```
while sleep 5:
  app = cat /var/local/current_source_app        # уже виден в recon: "main:206"
  if app != lampa_window and flag /tmp/dimmer_dimmed exists:
      restore_backlight_via_phoenix_curl()
      rm flag
```
(флаг создаёт/читает userjs через localhost-мост или совместный tmpfs-файл — протокол определить по результатам диагностики; не создавать сейчас).

### Тестовый план на TV (завтра, по порядку, каждый шаг — отдельное «ок»)

- T0 (read-only recon): `find / -name '*.user.js'` → точный путь userjs-каталога Odin; `ls /sys/class/backlight`, `find /sys -iname '*brightness*' -o -iname '*backlight*'`, `ls /proc/hisense` → нативный путь подсветки (запасной, записи не делать); `cat /var/local/current_source_app` при открытой Lampa → идентификатор окна для фазы 2.
- T1 (диагностика, без записи): diagnostic userjs, который только логирует (console + beacon на сервер): наличие `window.vowOS`, значение `getBrightness()`, read-проба ключа `backlight` (только get), события pause/play/seeking/keydown/pagehide/visibilitychange в окне Lampa, реальные keyCode Back/Home/ОК. Критерий: события приходят, яркость читается.
- T2 (первая запись, с согласия пользователя, в присутствии): `setBrightness` вручную один раз с пульта-теста: сохранить текущее, выставить минимум, убедиться глазами, вернуть. Зафиксировать диапазон значений (0..100?) и работает ли ключ `backlight` вместо/вместе с `brightness`. Критерий: восстановление возвращает ровно сохранённое значение, OSD-настройка в меню совпадает.
- T3 (e2e): включить dim-вариант с временным delayMs=10000; пауза в Lampa → через 10 с экран гаснет до минимума; play/клавиша/Back → восстановление; перемотка во время ARMED отменяет таймер; выход из приложения (Back до Home) во время DIMMED восстанавливает. Затем delayMs=60000.
- T4 (негативные): жёсткий переход Home без pagehide (если Odin убивает окно молча) → либо pagehide срабатывает (ок), либо включаем фазу 2 root-сервиса; перезагрузка страницы во время DIMMED; отключение через флаг и через удаление файла.

## Что именно требует проверки завтра (чек-лист)

1. Туннель: ПК включён + окно `coder ssh … -R 18008:<TV>:8008` открыто; сейчас (28.11 вечер) порт мёртв.
2. Точный путь Odin userjs-каталога на TV и способ туда положить файл (root, через основной тред с бэкапом).
3. В окне Lampa: есть ли `window.vowOS`; `getBrightness()` что возвращает; читается ли ключ `backlight` (только read).
4. Срабатывает ли `pagehide` при выходе Back→Home в Odin; реальные keyCode пульта.
5. Работает ли `setBrightness` физически (один тест с согласия, сразу с откатом) и каков диапазон/минимум.
6. Нативный sysfs-путь подсветки (для фазы 2 / аварийного отката из shell).
7. Визуально сверить меню настроек TV: что screensaver/таймеры — единственное штатное (подтверждение п.1 вывода).

Источники локальных копий: `vendor-evidence/` (recon-2026-11-28.txt, media-recon-*.txt, Appinfo-before-cleanup.json, sub-youtube/q0924-stock/odin-userjs/, app-mod-plan.md), alvidaa AGENTS.md в alvidaa-research.
