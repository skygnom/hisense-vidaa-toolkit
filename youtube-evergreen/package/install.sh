#!/bin/sh
# TubeFree-Evergreen slot installer for Hisense VIDAA Q0924 (MTK9618).
#
# Runs ON THE TV as root (dropbear). POSIX/busybox only. Idempotent for the
# same SLOT_INDEX. Does NOT touch the app package, the loader binary or
# slot 0 (system image); SafeStart fields stay untouched.
#
# What it does:
#   1. Creates $STORAGE/installation_<N>/{lib,content} for the patched build.
#   2. Copies the cobalt content directory from the stock system image
#      (fonts/icu/certs; identical files, needed by slot_management.cc).
#   3. Installs the patched libcobalt.so (uncompressed; the loader accepts
#      either .so or .lz4 per slot_management.cc).
#   4. Writes manifest.json (version must be >= system image version).
#   5. Creates app_key_<key>.good (required by AdoptInstallation).
#   6. Backs up the current installation_store pb and installs the new one
#      produced OFF-TV by tools/make_store_pb.py.
#
# Usage (on TV):
#   install.sh <slot_index 1|2> <patched libcobalt.so> <new store pb> [manifest.json]
#
# Rollback: rollback.sh  (restores the newest pb backup and removes the slot)
set -eu

SLOT_INDEX="${1:?usage: install.sh <slot 1|2> <libcobalt.so> <store.pb> [manifest.json]}"
LIBCOBALT="${2:?missing path to patched libcobalt.so}"
STORE_PB="${3:?missing path to new installation_store pb}"
MANIFEST="${4:-$(dirname "$0")/manifest.json}"

[ "$SLOT_INDEX" = 1 ] || [ "$SLOT_INDEX" = 2 ] || { echo "slot must be 1 or 2"; exit 1; }

STORAGE=/APPS2/.cobalt_storage
SLOT="$STORAGE/installation_$SLOT_INDEX"
TS=$(date +%Y%m%d-%H%M%S)
BACKUP="$STORAGE/backup-tubefree-$TS"

[ -d "$STORAGE" ] || { echo "no $STORAGE — is YouTube (Cobalt) installed?"; exit 1; }
[ -f "$LIBCOBALT" ] || { echo "no such file: $LIBCOBALT"; exit 1; }
[ -f "$STORE_PB" ] || { echo "no such file: $STORE_PB"; exit 1; }
[ -f "$MANIFEST" ] || { echo "no such file: $MANIFEST"; exit 1; }

# --- discover the app key from the existing store file name ---------------
STORE_NAME=$(ls "$STORAGE" | grep '^installation_store_.*\.pb$' | head -n1 || true)
if [ -n "$STORE_NAME" ]; then
    APP_KEY=$(echo "$STORE_NAME" | sed -e 's/^installation_store_//' -e 's/\.pb$//')
else
    # base64url("https://www.youtube.com/tv"), loader default URL
    APP_KEY="aHR0cHM6Ly93d3cueW91dHViZS5jb20vdHY="
    STORE_NAME="installation_store_${APP_KEY}.pb"
    echo "no existing store pb; using default app key $APP_KEY"
fi
echo "app key: $APP_KEY"

# --- find the stock content directory -------------------------------------
CONTENT_SRC=""
for c in \
    /APPS/pkgs/tv.vidaa.res.youtube/app/cobalt/content \
    /opt/youtube/app/cobalt/content \
    /opt/youtube/content ; do
    if [ -d "$c" ]; then CONTENT_SRC="$c"; break; fi
done
[ -n "$CONTENT_SRC" ] || { echo "stock cobalt content dir not found"; exit 1; }
echo "content source: $CONTENT_SRC"

# --- sanity: never overwrite a slot that is not ours ----------------------
if [ -d "$SLOT" ] && [ ! -f "$SLOT/.tubefree-slot" ]; then
    echo "$SLOT exists and is not a TubeFree slot — refusing to overwrite."
    echo "pick the other slot or remove it after inspection."
    exit 1
fi

mkdir -p "$BACKUP" "$SLOT/lib"
cp -a "$STORAGE/$STORE_NAME" "$BACKUP/" 2>/dev/null || true

# --- populate the slot -----------------------------------------------------
if [ ! -d "$SLOT/content" ]; then
    cp -a "$CONTENT_SRC" "$SLOT/content"
fi
cp "$LIBCOBALT" "$SLOT/lib/libcobalt.so"
rm -f "$SLOT/lib/libcobalt.lz4"   # loader prefers .lz4 when both exist
chmod 644 "$SLOT/lib/libcobalt.so"
cp "$MANIFEST" "$SLOT/manifest.json"
touch "$SLOT/app_key_${APP_KEY}.good"
rm -f "$SLOT"/app_key_*.bad 2>/dev/null || true
touch "$SLOT/.tubefree-slot"

# --- swap the installation store (atomic rename, like the loader does) ----
cp "$STORE_PB" "$STORAGE/.installation_store_tmp"
sync
mv "$STORAGE/.installation_store_tmp" "$STORAGE/$STORE_NAME"
sync

echo
echo "installed. backup of previous store: $BACKUP"
echo "slot: $SLOT"
ls -la "$SLOT" "$SLOT/lib"
echo
echo "next: start YouTube from the VIDAA menu and watch for the [tizentube] log."
echo "if the patched build fails to load, the loader auto-reverts to slot 0"
echo "(stock) after exhausting tries; manual rollback: rollback.sh"
