#!/bin/sh
PATH=/basic/bin:/bin:/usr/bin:/sbin:/usr/sbin
export PATH
trap "" HUP

DIR=/var/local/alvidaa
APP=/APPS/pkgs/tv.vidaa.app.operationui/CHA/apps/launcher/js/app.js
CACHE=/var/local/hisenseUI/cobalt_home/.cache/cobalt
BACKUP=$DIR/backup-v5-3-2-20261129
CANDIDATE=$DIR/candidate-native-home-ru-v5-3-2.js
ENVF=$DIR/systemui-v5-3-2.env
LOG=$DIR/update-v5-3-2.log
DONE=$DIR/update-v5-3-2.done
OLD_MD5=5b0fbe56bdfc48187e88add42e296730
NEW_MD5=843ad156f3cb6c2ea76d01dc081eefee

log() { printf '%s\n' "$*" >> "$LOG"; }
fail() { log "FAIL $*"; printf '%s\n' "FAIL $*" > "$DONE"; exit 1; }
md5of() { /bin/md5sum "$1" | /bin/sed 's/[^0-9a-f].*//'; }
live_systemui() {
  out=""
  for p in $(/bin/pidof SystemUI); do
    st=$(/bin/grep '^State:' "/proc/$p/status" 2>/dev/null)
    case "$st" in *Z*) ;; *) out="$out $p" ;; esac
  done
  set -- $out
  printf '%s\n' "$*"
}

/bin/rm -f "$DONE" "$LOG"
[ "$(md5of "$APP")" = "$OLD_MD5" ] || fail "unexpected current app.js"
[ "$(md5of "$CANDIDATE")" = "$NEW_MD5" ] || fail "candidate hash mismatch"
[ -f "$DIR/backup/app.js.stock" ] || fail "stock backup missing"
[ ! -e "$BACKUP" ] || fail "RU backup already exists"
/bin/mkdir "$BACKUP" || fail "cannot create RU backup"
/bin/cp -p "$APP" "$BACKUP/app.js.v5-3-1" || fail "cannot back up V5.3.1 app.js"

old=$(live_systemui)
set -- $old
old=$1
[ -n "$old" ] && [ -r "/proc/$old/environ" ] || fail "no live SystemUI"
creds_before=$(/bin/grep -E '^(Uid|Gid|Groups|CapEff):' "/proc/$old/status")
/bin/cat "/proc/$old/environ" > "$ENVF" || fail "cannot capture SystemUI env"
printf '\0' >> "$ENVF"
log "captured env from pid=$old"
/bin/kill -TERM "$old" 2>/dev/null

i=0
while [ "$i" -lt 20 ]; do
  [ -z "$(live_systemui)" ] && [ -z "$(/bin/pidof SystemUI)" ] && break
  /bin/sleep 1
  i=$((i + 1))
done
[ -z "$(/bin/pidof SystemUI)" ] || fail "SystemUI did not stop"
log "SystemUI stopped"

tmp="$APP.alvidaa-tmp"
/bin/cp "$CANDIDATE" "$tmp" || fail "cannot stage RU candidate"
/bin/chown 305:909 "$tmp" || fail "cannot set candidate owner"
/bin/chmod 0640 "$tmp" || fail "cannot set candidate mode"
/bin/mv -f "$tmp" "$APP" || fail "cannot install RU candidate"
for d in compiled_js uncompiled_js; do
  [ -d "$CACHE/$d" ] || fail "missing cache directory $d"
  /bin/mv "$CACHE/$d" "$BACKUP/$d" || fail "cannot back up cache $d"
  /bin/mkdir "$CACHE/$d" || fail "cannot recreate cache $d"
  /bin/chown 311:311 "$CACHE/$d" || fail "cannot own cache $d"
  /bin/chmod 0751 "$CACHE/$d" || fail "cannot chmod cache $d"
done
log "RU candidate installed; previous app and caches are in $BACKUP"

respawned=$(live_systemui)
if [ -z "$respawned" ]; then
  (
    cd /opt/hisenseUI || exit 1
    while IFS= read -r -d '' item; do
      case "$item" in *=*) export "$item" ;; esac
    done < "$ENVF"
    trap "" HUP
    exec /usr/local/bin/secure_exec SystemUI /opt/hisenseUI/startgui.sh >/dev/null 2>&1 </dev/null
  ) >/dev/null 2>&1 </dev/null &
  log "launched SystemUI"
fi

i=0
new=""
while [ "$i" -lt 40 ]; do
  new=$(live_systemui)
  [ -n "$new" ] && [ "$new" != "$old" ] && break
  /bin/sleep 1
  i=$((i + 1))
done
set -- $new
new=$1
[ -n "$new" ] || fail "SystemUI did not start"
[ "$(md5of "$APP")" = "$NEW_MD5" ] || fail "installed hash mismatch"
creds_after=$(/bin/grep -E '^(Uid|Gid|Groups|CapEff):' "/proc/$new/status")
[ "$creds_after" = "$creds_before" ] || log "WARN credentials differ"
printf '%s\n' -1000 > "/proc/$new/oom_score_adj" 2>/dev/null || true
log "OK old=$old new=$new"
printf '%s\n' "OK mode=update-v5-3-2 new=$new" > "$DONE"
