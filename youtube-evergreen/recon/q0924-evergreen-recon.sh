#!/bin/sh
# Read-only Evergreen recon for Hisense VIDAA Q0924. Runs on TV over SSH.
# Writes nothing on the TV; prints everything to stdout for the main thread
# to capture into a file. Confirms the assumptions install.sh relies on.
set -u

echo "=== date / uptime ==="
date; uptime

echo "=== storage dir ==="
ls -la /APPS2/.cobalt_storage/ 2>&1

echo "=== existing slots ==="
for i in 1 2; do
    d=/APPS2/.cobalt_storage/installation_$i
    if [ -d "$d" ]; then
        echo "--- $d"
        ls -la "$d" "$d/lib" 2>&1 | head -30
        cat "$d/manifest.json" 2>/dev/null
    else
        echo "--- installation_$i absent"
    fi
done

echo "=== store pb files (hexdump, <= 256 bytes each) ==="
for f in /APPS2/.cobalt_storage/installation_store_*.pb; do
    [ -f "$f" ] || continue
    echo "--- $f ($(wc -c < "$f") bytes)"
    od -A x -t x1z "$f" | head -20
done

echo "=== app_key / drain / good / bad markers anywhere in storage ==="
ls /APPS2/.cobalt_storage/installation_*/ 2>/dev/null | grep -E 'app_key_|drain' || echo "none"

echo "=== res package layout (system image = slot 0) ==="
ls -la /APPS/pkgs/tv.vidaa.res.youtube/ 2>&1
ls -la /APPS/pkgs/tv.vidaa.res.youtube/app/cobalt/ 2>&1
ls -la /APPS/pkgs/tv.vidaa.res.youtube/app/cobalt/lib/ 2>&1
du -sh /APPS/pkgs/tv.vidaa.res.youtube/app/cobalt/content/ 2>&1
cat /APPS/pkgs/tv.vidaa.res.youtube/app/cobalt/manifest.json 2>/dev/null || \
    cat /APPS/pkgs/tv.vidaa.res.youtube/manifest.json 2>/dev/null

echo "=== /opt/youtube (HU40-style mount, if present) ==="
ls -la /opt/youtube/ 2>&1 | head -15
mount | grep -E 'opt/youtube|APPS' 2>&1

echo "=== free space ==="
df -h /APPS2 /tmp /var/local 2>&1

echo "=== running youtube process ==="
ps aux 2>/dev/null | grep -E 'youtube' | grep -v grep || ps | grep youtube | grep -v grep

echo "=== loader environment of the running app (content/storage paths) ==="
PID=$(pidof youtube 2>/dev/null | awk '{print $1}')
if [ -n "$PID" ]; then
    tr '\0' '\n' < /proc/$PID/environ 2>/dev/null | grep -E 'COBALT|YOUTUBE|LD_LIBRARY' || echo "environ not readable"
fi

echo "=== evergreen_info (if exposed) ==="
find /APPS2/.cobalt_storage -maxdepth 2 -name '*evergreen*' 2>/dev/null || true

echo "=== updater traces ==="
ls /var/local/youtube/ 2>&1 | head -20
ls /tmp/youtube*/log/ 2>&1 | head -10

echo "=== done ==="
