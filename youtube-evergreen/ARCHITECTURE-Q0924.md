# YouTube на Hisense 65U7KQ / VIDAA Q0924 — архитектура и путь adblock

Дата анализа: 2026-11-28. Источники: стоковые файлы Q0924 (`q0924-stock/`),
исходники youtube/cobalt тег `25.lts.40` (файлы в `upstream/cobalt-25.lts.40/`),
аудит HU40 (`vidaa-nebula/docs/TUBEFREE-AUDIT-2026-11-11.md`).

## 1. Что стоит на Q0924 (доказано файлами)

- Приложение `tv.vidaa.app.youtube` (AppId 3, так же AppId 193 «YouTube TV»)
  = загрузчик `bin/youtube` (ELF32 ARM PIE, stripped) + шелл-скрипты.
- Движок: **Cobalt 25.lts.40 Evergreen**, `res/manifest.json` → версия
  Evergreen **5.40.2**, библиотека `libcobalt.lz4` (в распаковке 33 МБ
  `libcobalt.so`, строка версии `25.lts.40`).
- Загрузчик содержит проприетарный Starboard Hisense (NEEDED: libmfmsn,
  libkilbytools-mt, libcsp-*, libmali, libdirectfb и т.д.) и экспортирует
  Starboard API для libcobalt через встроенный elf_loader (не через dynsym —
  `readelf --dyn-syms` показывает 0 Sb-экспортов, таблица лежит в .rodata;
  извлечено 233 имени в `analysis/loader-sb-symbols.txt`).
- **sabi загрузчика** (строка в бинаре, сохранена в `analysis/loader-sabi.json`):
  arm v7a, hard-float vfpv3, eabi, `sb_api_version: 16`.
  Побайтово совпадает с апстримным `starboard/sabi/arm/hardfp/sabi-v16.json`
  тега 25.lts.40 (проверено скриптом, diff пустой).
- Все **136 неопределённых Sb*-символов** стоковой libcobalt покрываются
  таблицей загрузчика (`analysis/libcobalt-undef-sb.txt` vs
  `analysis/loader-sb-symbols.txt`, missing: none).

## 2. Защита

- `packageinfo.json`: SafeStart RSA-3072 покрывает **только**
  `bin/youtube` и `bin/crashpad_handler`. Скрипты запуска, статус.ini,
  ресурсный пакет и содержимое `/APPS2/.cobalt_storage` под SafeStart
  не подписаны. Загрузчик мы НЕ трогаем — установка через слоты это
  штатный механизм Evergreen.
- В коде выбора слота (апстрим `slot_management.cc`, строки которого
  побайтово совпадают со строками в бинаре загрузчика: «Active slot
  draining», «Failed to parse version from the manifest file at the
  installation path.», «CheckSabi failed», «The system image at index 0
  failed») **нет проверки подписи установленного слота**. Подпись
  проверяет только авто-апдейтер при скачивании; мы слот пишем напрямую,
  апдейтер в обход не нужен.

## 3. Механика слотов Evergreen (по исходникам 25.lts.40)

- Хранилище: `kSbSystemPathStorageDirectory` = `/APPS2/.cobalt_storage`
  (из youtube.ini `[cobalt] StoragePath`).
- Слоты: `installation_1`, `installation_2` (макс. 3; слот 0 =
  `<content>/app/cobalt` — системный образ, read-only по смыслу).
- Состояние: `installation_store_<app_key>.pb`, где
  `app_key = base64url("https://www.youtube.com/tv")` =
  `aHR0cHM6Ly93d3cueW91dHViZS5jb20vdHY=` (URL по умолчанию из
  `loader_app.cc`; подтвердить recon-скриптом по имени файла на TV).
- Формат pb: `InstallationStore{repeated Installation{is_successful,
  num_tries_left, priority}, roll_forward_to_installation}` —
  `installation_store.proto`; активный слот = priority 0.
- Условия загрузки слота N≠0 (`LoadSlotManagedLibrary`):
  1. манифест слота читается, версия ≥ версии слота 0 (иначе откат на 0);
  2. есть файл `app_key_*.good`, нет `.bad`, нет drain;
  3. `lib/libcobalt.so` **или** `lib/libcobalt.lz4` (достаточно .so);
  4. `content/` рядом;
  5. CheckSabi: sabi JSON библиотеки == sabi загрузчика;
  6. резолв `SbEventHandle`.
- Самолечение: сбой загрузки/падение → RevertBack, после 3 неудачных
  попыток слот помечается bad и загрузчик возвращается к слоту 0.
  Слот 0 не модифицируется → риска «кирпича» нет.
- Пометка успеха: после первого OnLoad libcobalt вызывает
  `MarkSuccessful()` (browser_module.cc, ветка SB_IS(EVERGREEN)).

## 4. Почему другие пути закрыты (с доказательствами)

- **Odin + userscripts (TizenTube)**: инъекция работает (логи TizenTube в
  аудите), но воспроизведение умирает на 44–63 с даже без adblock и без
  minter; UMP part 58 status 3 при подстановке PO-токена. Причина —
  антибот-аттестация YouTube, которую проходит только штатный Cobalt.
  Не лечится без подлинной аттестации (трогать её = out of scope).
- **CDP/отладчик в стоковом Cobalt**: строки DebugHub/DebugWebServer/
  debug_console в libcobalt.so отсутствуют — отладочный бэкенд собран
  выключенным (сертификационная сборка YouTube). Инъекции в рантайме нет.
- **Пересборка TizenTubeCobalt**: их репозиторий — Chromium-based Cobalt
  (все релизы v1.0.0–v2.0.3 публикуют только Android APK), несовместим с
  классическим Cobalt 25 лоадером Hisense. Но их JS-бандл
  (`@foxreis/tizentube`) движко-независим и уже лежит в
  `upstream/tizentube-1.15.2/`.
- **DNS/hosts**: реклама YouTube TV идёт с тех же доменов/в тех же
  ответах API, что и контент; аудит это подтвердил (снятие блокировки
  doubleclick ничего не изменило, сток с 2195 заблокированными хостами
  всё равно показывает рекламу).
- **MITM-прокси**: в libcobalt нет свитча `proxy-server`, env-прокси не
  читается; нужен прозрачный TLS-intercept с инъекцией CA и риском
  сломать TLS-bound аттестацию воспроизведения. Не выбрано.

## 5. Выбранный путь: свой Evergreen-слот с libcobalt 25.lts.40 + инъекция

Evergreen спроектирован ровно для подмены libcobalt без перепрошивки:
загрузчик Hisense поднимет любую библиотеку с совпадающим sabi и набором
символов. Апстрим youtube/cobalt 25.lts.40 самодостаточен (v8/skia/net
вендорятся в репозитории) и собирается под `evergreen-arm-hardfp`.

Инъекция (patch/0001-tizentube-inject.patch):
- `BrowserModule::OnLoad()` → `tizentube::MaybeInject(web_module_)` →
  существующий API `WebModule::ExecuteJavascript` (тот же, что у
  webdriver'а; строки `cobalt::webdriver` в стоковой libcobalt есть).
- Бандл TizenTube оборачивается в guard `window.__tt_injected`
  (идемпотентность при навигации/восстановлении после ошибки).
- Источник бандла: `/APPS2/.cobalt_storage/tubefree.user.js` (обновление
  без пересборки) или встроенная копия (gen_tizentube_embed.py).

Ограничение по таймингу: OnLoad срабатывает после исполнения JS приложения
(аналог document-end, не document-start как в Odin). Хуки TizenTube
(fetch/XHR/JSON.parse) ставятся на прототипы и фильтруют все вызовы,
сделанные после инъекции; загрузка плеера и рекламные решения происходят
при выборе видео — позже инъекции. Первый автоплей-превью на главной может
успеть до инъекции — это проверяется тестом на TV, не является блокером.

## 6. Что осталось проверить на TV (read-only recon, потом установка)

1. `recon/q0924-evergreen-recon.sh`: имя существующего
   `installation_store_*.pb` (подтверждение app_key), наличие/содержимое
   слотов, свободное место, путь content-директории, жив ли апдейтер.
2. Если Google когда-либо присылал Evergreen-обновление, активная версия
   может быть > 5.40.2 — тогда манифест нашего слота поднять до неё.
3. После установки: запуск YouTube из меню, лог `[tizentube] injection ok`,
   >10 мин воспроизведения, отсутствие прероллов, SponsorBlock.
4. Апдейтер Google может позже заменить слот своим обновлением —
   деградация мягкая (вернётся реклама), не поломка. Опционально:
   `--disable_updater_module` (свитч существует), но это требует правки
   start_youtube.sh — отдельное решение основного треда.

## 7. Два готовых трека внедрения

**Трек A (основной) — Evergreen-слот:** разделы 3–5. Патч, инструменты,
пакет, recon готовы; не хватает только скомпилированной libcobalt.so
(блокер — раздел 8). Единственный трек, который сохраняет штатный движок
с его аттестацией → воспроизведение не должно отличаться от стока.

**Трек B (запасной) — Odin userscript:** собран ранее в этом треде —
`tubefree-q0924/` (адаптер + `zz_tubefree_q0924.user.js` из
@foxreis/tizentube 1.15.2, `package.sh`, 9/9 node-тестов пройдены,
тарболл с SHA256SUMS). Q0924 Odin поддерживает userscripts с
document-start (подтверждено тестом по odin-userjs). Блокер трека B —
известный обрыв воспроизведения Odin на 44–63 с (HU40); на Q0924
сначала нужен контроль >10 мин немодифицированного Odin
(`requiresUnmodifiedOdinBaselineOverTenMinutesFirst` в deployment.json).
Если контроль пройдёт — установка userscript'а дёшевая и обратимая.

## 8. Точный остаток работ (блокер сборки)

Скомпилированной libcobalt.so нет: на этом сервере 14 ГБ свободного диска
и ~4 ГБ доступной RAM при 6 ядрах — недостаточно для дерева Cobalt
(v8+skia+ffmpeg+net, оценка 30–40 ГБ, линковка 33 МБ .so). Modal-песочница
не настроена (`bb modal account inspect` → «Set tokenId and tokenSecret»).
Остаток = одна машина-строитель: x86_64 Linux, ≥8 ГБ RAM (лучше 16),
≥40 ГБ диска, 1–3 ч CPU. Рецепт: BUILD.md. После сборки —
`tools/validate_build.py` (уже проверен на стоковой библиотеке) и
установка через `package/install.sh`.
