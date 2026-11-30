# VK Видео и Rutube на Hisense 65U7KQ (VIDAA Q0924): итоги исследования и патчи

Дата: 2026-11-28. Класс данных: личное устройство, открытые клиентские сборки.
Ограничения соблюдены: на TV ничего не менялось, DRM не трогался, наружу ничего не отправлялось
(только чтение публичных API без авторизации).

## Rutube

### Реальный клиент (доказано, не по догадке)
- Кэш Odin-webengine с TV (`evidence/cc-*.ldb`): приложение открывает origin
  `https://tv-vidaa.rutube.ru` и грузит бандл
  `https://rutube.ru/tv-release/hisense.server/hisense/main.3ec57d31.js` (есть и более старый
  `main.88bf555a.js` в кэше — предыдущая версия).
- Внутри `main.3ec57d31.js` конфиг: `kj={name:"hisense",platform:"hisense-smarttv",
  referer:"https://tv-vidaa.rutube.ru",...}`.
- Клиент — обычное веб-приложение в Odin (Chromium-форк Hisense), нативного пакета Rutube
  на TV нет (`stock-files/APPS/pkgs/appinfo.json` — только TV Browser и YouTube).

### Рекламный пайплайн (клиентский, CSAI)
1. Клиент запрашивает `rutube.ru/api/play/options/{id}/?...&ad_ver=v2&ac_client=linux_tv...`.
2. Из ответа `parseAdverts()` читает `advert.video.ad_breaks[]` → `url_templates` → VAST-запросы
   (полный VAST-клиент в бандле, dailymotion vast-client), `player_name:"linux_tv"`,
   `appn:"local.html.smart.tv"`. Рекламные ролики проигрываются отдельным источником
   (`updateSrc(fileURL)` рекламного медиа), НЕ вшиты в контентный m3u8.
3. Если `advert` пуст/`null` → `parseAdverts()` возвращает false → ни одного VAST-запроса.
4. Дополнительно: `appearance.advert_skin_type` — баннер-скин на плеере;
   `/api/play/options/advert/white-list/` — серверный белый список (у нас вернул `[27839065]`);
   `/pangolin/api/tv/features/advert-disable` — платное отключение рекламы (не используем).

### Сетевые пробы (живые, 2026-11-28)
- 3 видео с полным набором ТВ-параметров (ad_ver=v2, ac_client=linux_tv, referer tv-vidaa):
  `advert: null`. Те же видео с веб-referer и без него: `advert: []`.
- 4 популярных фильма из поиска: аналогично `null`/`[]`.
- Вывод: раздача рекламы таргетирована (cookie/uid/гео/правила advert_rule_id), с этого сервера
  анонимно не воспроизводится. Пустой `advert` = штатный «безрекламный» ответ, который клиент
  обрабатывает корректно (7 сохранённых реальных ответов — все с `advert:[]`, воспроизведение
  контента в них не зависит от рекламных полей).

### Патч
`patch/zz_noads_rutube.user.js` — userscript для Odin:
- `@match` tv-vidaa.rutube.ru, rutube.ru/tv-release/*, rutube.ru/*;
- хукает fetch и XMLHttpRequest; только для URL `/api/play/options/` пересобирает JSON:
  `advert=null`, `appearance.advert_skin_type=null`;
- остальные запросы и ответы не буферизует и не меняет (медиасегменты проходят тем же объектом).

## VK Видео

### Реальный клиент (доказано)
- `https://vk.ru/tv-app/lib?version=latest&platform=vidaa` → 302 на
  `strimora.com/prod/tvvkcom/v2.4.86/vidaa/index.html` (`vk/headers.txt`, `vk/index.html`).
- index.html грузит `strimora.com/tv-app/stv-player-sdk?file=app.js` (= `vk/stv-player-sdk.js`,
  Shaka Player v4.13.2 + IMA-подобный ad manager + полный VAST-клиент) и локальный `vk/app.js`.
- localStorage webengine с TV (`evidence/ls-001190.ldb`) содержит origin `https://strimora.com`
  и ключ `vast-client-total-calls` — то есть VAST-клиент реально исполнялся на этом TV.
  Это прямое доказательство клиентской вставки рекламы (CSAI) у VK.

### Рекламный пайплайн (клиентский)
1. Плеер/SDK получает playback-info (`method/video.getForPlay` и др.); в JSON у видео поле
   `ads` (схема `/VideoAds`: `can_play, midroll_percents, params{puid1..21,sign}, sections,
   slot_id, timeout, autoplay_preroll`) — и в app.js, и в stv-player-sdk.js.
2. Из `params` строится VAST-запрос: транспорт `https://ad.mail.ru/vp` (в SDK), часть слотов —
   Яндекс `https://yandex.ru/ads/system/adsdk.js`. Баннеры — `r.mradx.net`.
3. Пауза-реклама: `method/video.getAdsData` → массив `pause[]` (флаги `adv_on_pause_*`).
4. Снэкбар-реклама: `https://ad.mail.ru/mobile/{slot}?asid|vk_id=...`.
5. Флаг `subtodisable_ads` (подписка отключает рекламу) — серверный, не трогаем.
6. Серверной вшивки в контентный поток не видно: контент идёт с vkvd*/okcdn CDN (m3u8/mp4),
   реклама — отдельными VAST-медиа через ad manager (`disableHLSInterstitial` и т.п.).
   SCTE-35/ad_urls есть только для ТВ-программ (live), там же ad_sdk_vendor — не трогаем.

### Патч
`patch/zz_noads_vk.user.js`:
- `@match` strimora.com, tv.vk.ru, vk.ru, vkvideo.ru, *.vkvideo.ru;
- вырезает из любых JSON-ответов API рекурсивно ключи `ads`/`advert` (объекты) и массивы
  `pause[]` с баннерами (по сигнатуре slot_id/next_show_after); дешёвый пред-фильтр по
  подстрокам `"ads"`/`"advert"`/`"pause"`, медиа и не-JSON не буферизуются (fetch — только
  Content-Type с `json`);
- запасной контур: блокирует запросы к `ad.mail.ru`, `*.mradx.net`, `yandex.ru/ads/*`
  (fetch → пустой `<VAST/>` для /vp, XHR → редирект на same-origin 404, `<script src>` → выкидывается
  из appendChild/insertBefore), API/контентные хосты не затрагиваются.

## Почему это не «блокировка всего видео»
- Rutube: при `advert:null` плеер по коду просто не создаёт advertTemplates и сразу играет
  контент (проверено на 7 реальных ad-free ответах — клиент так уже работает).
- VK: отсутствие поля `ads` — штатный кейс (есть видео без рекламы, подписка, детский режим);
  VAST с пустым ответом обрабатывается веткой «No more ads are available» и пропускает брейк.

## Что НЕ подтверждено
- Серверная вставка рекламы в контентный m3u8 (SSAI): не обнаружена в коде обоих клиентов,
  но живого сетевого дампа с TV с рекламным показом у нас нет (таргетированная реклама
  анонимно с сервера не воспроизводится). Если на TV после патча реклама всё же появится
  внутри видеопотока — это будет признаком SSAI для конкретного контента, и userscript её
  не уберёт; тогда нужен дамп сегментов (основной тред).
- Регистрация новых user.js не требуется (см. раздел «Путь установки»): version.json —
  версионный дескриптор стокового набора, не манифест; Odin перечисляет файлы сканированием
  каталога (подтверждено практикой TubeFree на HU40 и отсутствием любого списка файлов).
  Критичны права 313:313 / 0440.

## Созданные файлы
- `patch/zz_noads_rutube.user.js` (sha256 a93380d3…3218d98)
- `patch/zz_noads_vk.user.js` (sha256 e7ee3005…880e78)
- `tests/run-tests.cjs` — стенд Node (мок fetch/XHR/DOM), 26 проверок
- `rutube/live-po-tv.json` — живой play-options с ТВ-параметрами (advert:null)

## Локальные проверки (пройдены, node tests/run-tests.cjs — ALL TESTS PASSED)
- node --check обоих скриптов.
- Rutube: advert/skin вырезаются (fetch и XHR); контентные поля и video_balancer неизменны;
  медиа-ответы проходят тем же объектом; регрессия — 7 реальных po-*.json проходят байт-в-байт.
- VK: `ads` вырезается из video.getForPlay, hls/mp4 url нетронуты; pause-баннеры пустеют;
  сегменты не буферизуются; ad.mail.ru/vp → пустой VAST, mobile/mradx/yandex блокируются,
  api.vk.ru не блокируется; XHR-редирект на same-origin; adsdk.js выкидывается из DOM;
  ad-free JSON байт-в-байт.

## Путь установки на Q0924 (подтверждено)

Абсолютный путь активного каталога userscript:

    /var/local/webengine/odin_home_browser/userjs/

Источники:
- Q0924 `sub-lampa/tv-ref/start_odin.sh:76`: `export ODIN_USER_SCRIPT_ROOT="$ODIN_HOME/userjs/"`.
- Q0924 процесс браузера (recon-2026-11-28.txt:293): `--cache-path=/var/local/webengine/odin_home_browser`,
  а в start_odin.sh:185 `--cache-path=$ODIN_HOME` → ODIN_HOME=/var/local/webengine/odin_home_browser.
- Стоковая копия этого каталога уже снята: `sub-youtube/q0924-stock/odin-userjs/`
  (маркер USERJS_READY — каталог активно используется Odin на этом TV).
- Независимое подтверждение механизма на HU40: vidaa-nebula/docs/TUBEFREE.md:59 и
  TUBEFREE-AUDIT-2026-11-11.md:20 — тот же путь, TubeFree ставил свои zz_*.user.js простым
  копированием в каталог.

Регистрация: version.json и USERJS_READY обновлять НЕ нужно. version.json
(`{"name":"userjs","versionName":"9.0.11"}`) — версионный дескриптор стокового набора по
образцу url-filter.json (start_odin.sh:85-119 копирует пакетные файлы в ODIN_HOME по версии),
а не манифест скриптов; списка файлов нет нигде → Odin перечисляет `*.user.js` сканированием
каталога. TubeFree на HU40 добавлял файлы без правки version.json/USERJS_READY, и они
исполнялись (кроме случая с правами, ниже).

Права — критично (грабля с HU40, TUBEFREE-AUDIT): браузер работает под uid/gid 313
(UhisBrowser). Файл root:root 0640 Odin прочитать не смог и скрипт молча не загружался.
Стоковые скрипты: владелец 313:313, режим 0440. При установке: `chown 313:313` (или
UhisBrowser:UGhisBrowser), `chmod 0440`.

## Необходимые TV-тесты (основной тред, после backup)
1. Установка: скопировать оба .user.js в `/var/local/webengine/odin_home_browser/userjs/`
   с владельцем 313:313 и режимом 0440; version.json/USERJS_READY не трогать.
   Откат = удалить два файла. Проверить загрузку по логам `[noads-*] installed`.
2. Rutube: запустить приложение, открыть 3–5 видео (включая длинные, где были midroll):
   контент играет сразу, без преролла/пауз; в логах `advert section stripped`.
3. VK Видео: открыть видео, где раньше был преролл; проверить midroll на длинном видео,
   паузу (баннер не появляется), запуск без задержек; логи `ad fields stripped`/`blocked`.
4. Регрессия: живые каналы/ТВ-программы VK (там SCTE-35) и платный контент — воспроизведение
   не сломано; перемотка/качество работают.
5. Если реклама видна внутри самого видео на конкретном ролике — снять список сегментов m3u8
   (SSAI-проверка) и вернуть результат сюда.
