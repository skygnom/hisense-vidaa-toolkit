#!/usr/bin/env bash
# tv-snap.sh — периодический read-only снимок состояния TV во время
# воспроизведения Lampa+TorrServer. Запускается на управляющем хосте,
# на TV только читает /proc, /var/log и занятость кэша (du, всё read-only;
# ничего не пишет на TV).
#
# Использование:
#   ./tv-snap.sh [длительность_с=1800] [интервал_с=10] > snap-$(date +%H%M).log
#
# Коррелируется с телеметрией плагина по меткам времени (TV и хост могут
# расходиться по часам — в каждом снимке печатается TV_DATE для сдвига).
set -u
DUR="${1:-1800}"
INT="${2:-10}"
TV_HOST="${TV_HOST:-127.0.0.1}"
TV_PORT="${TV_PORT:-18008}"
TV_SSH_KEY="${TV_SSH_KEY:-$HOME/.ssh/hisense_tv_root_ed25519}"
TV_KNOWN_HOSTS="${TV_KNOWN_HOSTS:-$HOME/.ssh/known_hosts}"
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=8
  -o UserKnownHostsFile="$TV_KNOWN_HOSTS"
  -i "$TV_SSH_KEY"
  -p "$TV_PORT" "root@$TV_HOST")

REMOTE='
export PATH=/usr/local/bin:/bin:/usr/bin:/sbin:/usr/sbin
B=busybox
echo "TV_DATE $($B date +%s) $($B date "+%H:%M:%S")"
echo "FREE"; $B free -m | $B awk "NR<=2"
echo "MEMINFO"; $B awk "/^(MemAvailable|MemFree|Buffers|Cached|Committed_AS|CommitLimit|Active|Inactive|SReclaimable):/{print}" /proc/meminfo
echo "PSI_MEM"; cat /proc/pressure/memory 2>/dev/null
echo "OOM_KILL"; $B awk "/^oom_kill/{print}" /proc/vmstat
echo "DMESG_OOM"; $B dmesg 2>/dev/null | $B grep -i "out of memory\|oom-kill\|killed process" | $B tail -3
echo "NETDEV"; $B awk "/(eth0|wlan0):/{print \$1, \$2, \$10}" /proc/net/dev
echo "RSS"
for p in $($B pidof browser zenixservicework mediamain 2>/dev/null); do
  r=$($B awk "/^VmRSS:/{print \$2}" /proc/$p/status 2>/dev/null)
  s=$($B awk "/^VmSwap:/{print \$2}" /proc/$p/status 2>/dev/null)
  n=$($B awk "/^Name:/{print \$2}" /proc/$p/status 2>/dev/null)
  c=$($B grep -a -o "type=[a-z]*" /proc/$p/cmdline 2>/dev/null | $B head -1)
  echo "  pid=$p name=$n rss_kb=$r swap_kb=$s $c"
done
echo "ODIN_CACHE_DU"
for d in /var/local/webengine /var/local/webengine/odin_home_browser/Cache /var/local/webengine/odin_home_browser/Media* /var/local/webengine/odin_home_browser/Code*; do
  [ -d "$d" ] && echo "  $($B du -sk "$d" 2>/dev/null | $B awk "{print \$1}") kb $d"
done
echo "CONN_8090"; $B netstat -tn 2>/dev/null | $B awk "/:8090/{print}"
echo "VDEC_WARN"; $B grep -c "codec private memory not released" /var/log/messages 2>/dev/null
echo "VDEC_TAIL"; $B grep "codec\|vdec\|VDEC" /var/log/messages 2>/dev/null | $B tail -3
'

echo "# tv-snap start $(date -Is) dur=${DUR}s int=${INT}s"
END=$((SECONDS + DUR))
while [ $SECONDS -lt $END ]; do
  echo "===== SNAP host=$(date -Is) ====="
  "${SSH[@]}" "$REMOTE" 2>&1 | grep -v '^$'
  sleep "$INT"
done
echo "# tv-snap end $(date -Is)"
