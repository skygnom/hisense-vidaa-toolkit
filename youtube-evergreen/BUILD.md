# Сборка TubeFree-Evergreen libcobalt.so для VIDAA Q0924

Цель: `libcobalt.so` из апстримного youtube/cobalt тега **25.lts.40** с
патчем `patch/0001-tizentube-inject.patch`, загружаемая штатным
загрузчиком Hisense как Evergreen-слот.

## Требования к машине

- x86_64 Linux (Ubuntu 22.04 подходит), ≥8 ГБ RAM (комфортно 16),
  ≥40 ГБ свободного диска, 4+ ядра, 1–3 ч.
- Этот сервер НЕ подходит (14 ГБ диска, ~4 ГБ RAM). Варианты: Modal
  (`bb modal`, нужен token в настройках плагина), любой VPS/десктоп.

## Шаги

```sh
# 1. Исходники (self-contained: v8, skia, ffmpeg, net вендорятся в репо)
git clone --depth 1 --branch 25.lts.40 https://github.com/youtube/cobalt
cd cobalt

# 2. Патч инъекции
patch -p1 < /path/to/sub-youtube/patch/0001-tizentube-inject.patch
# применяется с небольшими offset'ами — это нормально

# 3. Встроенный бандл TizenTube (или положите свой userScript.js)
python3 /path/to/sub-youtube/tools/gen_tizentube_embed.py \
    /path/to/sub-youtube/upstream/tizentube-1.15.2/package/dist/userScript.js \
    cobalt/browser/tizentube_script_embedded.h

# 4. Тулчейн/зависимости платформы (см. docker/ в репозитории — там же
#    готовый образ сборки; альтернатива: поставить clang по README Cobalt)
python3 download_resources.py   # если потребует gn/ninja/clang

# 5. Конфигурация Evergreen arm hard-float, SB API 16 (sabi == загрузчику)
python3 cobalt/build/gn.py -p evergreen-arm-hardfp -C gold
#   (эквивалент: gn gen out/evergreen-arm-hardfp_gold --args='target_platform="evergreen-arm-hardfp" build_type="gold" target_cpu="arm" target_os="linux"')

# 6. Сборка
ninja -C out/evergreen-arm-hardfp_gold cobalt_install
# Результат: out/evergreen-arm-hardfp_gold/install/.../libcobalt.so (+ content/)
```

Если `download_resources.py`/`gn.py` потребуют depot_tools или clang не
той версии — используйте Dockerfile из `docker/` репозитория (это
эталонное окружение сборщиков Cobalt 25).

## Проверка результата (обязательна до установки)

```sh
python3 /path/to/sub-youtube/tools/validate_build.py \
    --libcobalt out/evergreen-arm-hardfp_gold/install/usr/share/cobalt/lib/libcobalt.so \
    --loader    /path/to/sub-youtube/q0924-stock/app/bin/youtube \
    --manifest  /path/to/sub-youtube/package/manifest.json \
    --system-manifest /path/to/sub-youtube/q0924-stock/res/manifest.json
```

Все проверки должны быть PASS (набор проверен на стоковой libcobalt —
она проходит его полностью). Особенно важны: sabi идентичен, все
неопределённые Sb* покрыты загрузчиком, версия манифеста ≥ 5.40.2.

Content-директорию для слота собирать не нужно: `package/install.sh`
копирует её со слота 0 на TV.

## Установка (делает основной тред)

1. Recon: `recon/q0924-evergreen-recon.sh` (read-only) — подтвердить
   app_key, свободный слот, место, версии.
2. Скопировать с TV `installation_store_<key>.pb`, прогнать
   `tools/make_store_pb.py --input store.pb --our-index <1|2> --output new.pb`,
   вернуть `new.pb` на TV.
3. На TV: `package/install.sh <слот> <libcobalt.so> <new.pb>` → бэкап pb,
   слот, good-файл, атомарная замена стора.
4. Запуск YouTube из меню. Лог `[tizentube] injection ok`.
5. Откат в любой момент: `package/rollback.sh` — возвращает pb и
   удаляет слот. Плюс автоматический откат загрузчиком после 3 неудачных
   стартов (слот помечается bad, грузится слот 0).
