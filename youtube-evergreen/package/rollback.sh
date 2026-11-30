#!/bin/sh
# Roll back a TubeFree-Evergreen slot install on Hisense VIDAA Q0924.
# Restores the most recent store backup (or the one given as $2) and
# removes the slot directory ($1, default: auto-detect the slot we marked).
set -eu

STORAGE=/APPS2/.cobalt_storage
SLOT_INDEX="${1:-}"
BACKUP_DIR="${2:-}"

if [ -z "$SLOT_INDEX" ]; then
    for i in 1 2; do
        if [ -f "$STORAGE/installation_$i/.tubefree-slot" ]; then
            SLOT_INDEX=$i
            break
        fi
    done
fi
[ -n "$SLOT_INDEX" ] || { echo "no TubeFree slot found; nothing to roll back"; exit 0; }

STORE_NAME=$(ls "$STORAGE" | grep '^installation_store_.*\.pb$' | head -n1)
[ -n "$STORE_NAME" ] || { echo "no installation_store pb found"; exit 1; }

if [ -z "$BACKUP_DIR" ]; then
    BACKUP_DIR=$(ls -d "$STORAGE"/backup-tubefree-* 2>/dev/null | sort | tail -n1)
fi
[ -n "$BACKUP_DIR" ] && [ -f "$BACKUP_DIR/$STORE_NAME" ] || {
    echo "no backup of $STORE_NAME found; store left untouched"
    echo "remove the slot manually: rm -rf $STORAGE/installation_$SLOT_INDEX"
    exit 1
}

cp "$BACKUP_DIR/$STORE_NAME" "$STORAGE/.installation_store_tmp"
sync
mv "$STORAGE/.installation_store_tmp" "$STORAGE/$STORE_NAME"
rm -rf "$STORAGE/installation_$SLOT_INDEX"
sync

echo "rolled back: store restored from $BACKUP_DIR, slot $SLOT_INDEX removed."
echo "stock YouTube (slot 0 / previous slot) will load on next start."
