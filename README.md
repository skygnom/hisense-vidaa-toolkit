# Hisense VIDAA Toolkit

Community tools for a Hisense 65U7KQ / 65U61KEVS running VIDAA Q0924. The repository contains the Russian Free My TV launcher, VK/Rutube userscripts, Lampa diagnostics, a root/Dropbear installer, an Evergreen YouTube research track, and setup guides.

**Use only on your own TV. This is not an official Hisense project. Do not use it to bypass DRM, subscriptions, or paid content.**

Russian version: [README.ru.md](README.ru.md).

## Included

- Free My TV V5.3.2: Russian UI, 19 wallpapers, optional 10-minute slideshow, glass tabs, normal/full-tile icon modes, custom app ordering, and up to 8 recent launches made from the launcher.
- Eight original wallpapers embedded as data URIs. Their bytes are verified against the manifest; no resizing or recompression is performed by the build.
- VK Video and Rutube userscripts that remove client-side ad fields. Server-stitched ads, if present on a particular video, need separate evidence.
- Lampa + TorrServer telemetry and analysis for memory, decoder, buffering, and network issues, with Python and Windows PowerShell collectors.
- Q0924 root/Dropbear installer and the re_sshd boot service. Netflix and Prime Video background startup is stopped; the apps themselves remain installed and can be opened manually.
- Evergreen YouTube research: source patch and build tools. No prebuilt Cobalt library is included.
- Setup and picture-quality guides, including a careful Lampa-only dim-on-pause plan.

## Not included

- Private SSH keys, host keys, credentials, device identifiers, logs, or Coder workspace names.
- Proprietary Hisense binaries, stock `app.js`, `libcobalt`, or a complete vendor-containing launcher bundle.
- Google Play, Android APKs, VLC, or Yandex Music. VIDAA is not Android.
- Prebuilt Dropbear or Cobalt binaries. Supply your own binaries built for the target architecture.

## Build the launcher

Requirements: Node.js 18+ and your own stock launcher `app.js`.

```bash
node launcher/build-native-75u8qtuk-ru.cjs \
  /path/to/your/stock-app.js \
  launcher/out/native-candidate-75u8qtuk-ru.js
```

The builder verifies the stock revision and every selected wallpaper. The resulting file can be large because the original wallpapers are intentionally preserved. The default output directory is inside this repository; do not publish a vendor-containing build unless its license permits that.

## Tests

```bash
node launcher/free-my-tv-75u8qtuk-ru.test.cjs
node apps/vk-rutube/run-tests.cjs
cd lampa && ./verify.sh
bash -n root/re_sshd/install.sh examples/update-home-v5-3-2.sh
python3 -m py_compile root/build-installer.py youtube-evergreen/tools/*.py
```

The PowerShell collector has a separate runtime check on Windows: run `lampa/run-collect.cmd`, then open `http://127.0.0.1:8877/health`.

## Root installer

Build an IPK only with your own ARMv7 Dropbear binaries and your own public key:

```bash
python3 root/build-installer.py \
  --bin-dir /path/to/dropbear-bin \
  --public-key ~/.ssh/id_ed25519.pub \
  --output root/installer.ipk
```

The installer does not include a private key. `root/re_sshd/install.sh` uploads the service and merges `serviceList.json` after making a backup. Read the scripts and your model/firmware notes before running them.

## Connection settings

The scripts use environment variables instead of personal paths or workspace names:

- `CODER_WORKSPACE` — your Coder workspace, for example `yourname/main`.
- `TV_IP` — TV address on your LAN.
- `TV_HOST` and `TV_PORT` — SSH endpoint used by diagnostics; a reverse tunnel is also supported.
- `TV_SSH_KEY` and `TV_KNOWN_HOSTS` — your key and known-hosts files.

## Documentation

Start with `docs/Hisense-инструкция.md` and `docs/u7kq-picture-settings-guide.md`. The YouTube track is research, not a proven ad-free implementation. Read `youtube-evergreen/ARCHITECTURE-Q0924.md` before attempting a build.

## License and notices

New community tooling is MIT licensed; see `LICENSE` and `NOTICE.md`. Free My TV and Dropbear have their own licenses. Wallpaper provenance is documented in `ART-SOURCES.md`.
