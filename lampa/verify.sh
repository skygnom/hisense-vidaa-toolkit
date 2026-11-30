#!/usr/bin/env bash
# verify.sh — автоматические проверки диагностического комплекта Lampa+TorrServer.
# Запуск из каталога комплекта: ./verify.sh
# Всё локально и read-only по отношению к TV; сетевой самотест поднимает
# collect.py на loopback:18877 и гасит его.
set -u
cd "$(dirname "$0")"
FAIL=0
ok()  { echo "OK   $1"; }
bad() { echo "FAIL $1"; FAIL=1; }

# 1. Синтаксис файлов
bash -n tv-snap.sh 2>/dev/null && ok "tv-snap.sh: bash -n" || bad "tv-snap.sh: синтаксис"
node --check lampa-telemetry.js 2>/dev/null && ok "lampa-telemetry.js: node --check" || bad "lampa-telemetry.js: синтаксис"
node --check test-telemetry.js 2>/dev/null && ok "test-telemetry.js: node --check" || bad "test-telemetry.js: синтаксис"
python3 -m py_compile collect.py analyze.py 2>/dev/null && ok "collect.py, analyze.py: py_compile" || bad "python: компиляция"

# 2. Юнит-тесты хелперов плагина
node test-telemetry.js >/dev/null 2>&1 && ok "test-telemetry.js: юнит-тесты" || bad "test-telemetry.js: юнит-тесты"

# 3. Патчи применяются к эталонному start_odin.sh
for v in A B C; do
  cp tv-ref/start_odin.sh /tmp/verify-odin-$v.sh
  if patch -s /tmp/verify-odin-$v.sh patch/start_odin.variant-$v.diff >/dev/null 2>&1; then
    if cmp -s /tmp/verify-odin-$v.sh patch/start_odin.variant-$v.sh; then
      ok "variant-$v: diff применяется, результат совпадает с готовым файлом"
    else
      bad "variant-$v: diff применился, но результат != готовому файлу"
    fi
  else
    bad "variant-$v: diff не применяется"
  fi
  rm -f /tmp/verify-odin-$v.sh
done
# патч не трогает exec-строку и exec-время (обратимость: только OPTIONS)
for v in A B C; do
  grep -q '^exec \$WEBENGINE_BIN_DIR/browser' patch/start_odin.variant-$v.sh \
    && ok "variant-$v: exec-строка на месте" || bad "variant-$v: нет exec-строки"
done

# 4. Самотест collect.py + analyze.py на синтетических данных
TD=$(mktemp -d)
trap 'rm -rf "$TD" /tmp/verify-odin-*.sh 2>/dev/null' EXIT
python3 collect.py --port 18877 --out "$TD/diag.jsonl" --www . > "$TD/server.log" 2>&1 &
SPID=$!
sleep 1

# health
curl -fsS http://127.0.0.1:18877/health >/dev/null 2>&1 && ok "collect.py: /health" || bad "collect.py: /health"

# плагин отдаётся с подстановкой адреса приёмника
JS=$(curl -fsS http://127.0.0.1:18877/lampa-telemetry.js 2>/dev/null)
echo "$JS" | grep -q 'http://127.0.0.1:18877/diag' \
  && ok "collect.py: плагин отдаётся, __DIAG_COLLECTOR_URL__ подставлен" \
  || bad "collect.py: подстановка адреса приёмника"
echo "$JS" | grep -q '__DIAG_COLLECTOR_URL__' \
  && bad "collect.py: токен остался неподставленным" \
  || ok "collect.py: токенов-остатков нет"

# POST /diag с синтетической сессией: рост heap до 90% лимита, затык, ошибка сети
BODY='{"batch":[
 {"s":"test","ts":"2026-11-28T20:00:00Z","type":"boot","data":{"ua":"OdinTest","mem":{"usedMB":50,"totalMB":60,"limitMB":300},"gcExposed":true,"cleanup":true,"collector":"http://127.0.0.1:18877/diag"}},
 {"s":"test","ts":"2026-11-28T20:00:05Z","type":"sample","data":{"t":10,"paused":false,"rs":4,"ns":2,"buffered":{"ranges":1,"total":200,"ahead":150,"behind":0,"gaps":0},"played":{"ranges":1,"total":10},"seekable":{"ranges":1,"total":3600},"mem":{"usedMB":100,"totalMB":120,"limitMB":300},"frames":{"total":300,"dropped":0},"stuckMs":0}},
 {"s":"test","ts":"2026-11-28T20:00:10Z","type":"sample","data":{"t":15,"paused":false,"rs":4,"ns":2,"buffered":{"ranges":1,"total":250,"ahead":180,"behind":0,"gaps":0},"played":{"ranges":1,"total":15},"seekable":{"ranges":1,"total":3600},"mem":{"usedMB":200,"totalMB":220,"limitMB":300},"frames":{"total":450,"dropped":1},"stuckMs":0}},
 {"s":"test","ts":"2026-11-28T20:00:15Z","type":"event-stalled","data":{"t":15,"paused":false,"rs":2,"ns":2,"buffered":{"ranges":1,"total":250,"ahead":0,"behind":0,"gaps":0},"played":{"ranges":1,"total":15},"seekable":{"ranges":1,"total":3600},"mem":{"usedMB":280,"totalMB":290,"limitMB":300},"frames":{"total":450,"dropped":60},"stuckMs":70000}},
 {"s":"test","ts":"2026-11-28T20:00:16Z","type":"event-error","data":{"t":15,"paused":false,"rs":0,"ns":3,"buffered":{"ranges":0,"total":0,"ahead":0,"behind":0,"gaps":0},"played":{"ranges":1,"total":15},"seekable":{"ranges":1,"total":3600},"mem":{"usedMB":280,"totalMB":290,"limitMB":300},"error":{"code":2,"msg":"network"},"stuckMs":71000}}
]}'
curl -fsS -X POST -H 'Content-Type: text/plain' --data "$BODY" http://127.0.0.1:18877/diag >/dev/null 2>&1 \
  && ok "collect.py: POST /diag принят" || bad "collect.py: POST /diag"

# beacon GET /diag?b=
BENC=$(python3 -c 'import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1]))' '{"batch":[{"s":"test2","ts":"2026-11-28T20:01:00Z","type":"boot","data":{"ua":"Beacon"}}]}')
curl -fsS "http://127.0.0.1:18877/diag?b=$BENC" >/dev/null 2>&1 \
  && ok "collect.py: beacon GET /diag?b= принят" || bad "collect.py: beacon"

kill $SPID 2>/dev/null; wait $SPID 2>/dev/null

# analyze.py находит синтетические подписи
OUT=$(python3 analyze.py "$TD/diag.jsonl" 2>/dev/null)
echo "$OUT" | grep -q 'heap-pressure' && ok "analyze.py: подпись heap-pressure" || bad "analyze.py: heap-pressure"
echo "$OUT" | grep -q 'buffer-bloat' && ok "analyze.py: подпись buffer-bloat" || bad "analyze.py: buffer-bloat"
echo "$OUT" | grep -q 'player-error' && ok "analyze.py: подпись player-error" || bad "analyze.py: player-error"
echo "$OUT" | grep -q 'decoder-drops' && ok "analyze.py: подпись decoder-drops" || bad "analyze.py: decoder-drops"
echo "$OUT" | grep -q 'СТОП' && ok "analyze.py: точка остановки найдена" || bad "analyze.py: точка остановки"

# analyze.py со снимком tv-snap (синтетика)
cat > "$TD/snap.log" <<'EOF'
===== SNAP host=2026-11-28T20:00:00+00:00 =====
RSS
  pid=100 name=browser rss_kb=300000
  pid=101 name=zenixservicework rss_kb=400000
OOM_KILL
oom_kill 5
VDEC_WARN
12
===== SNAP host=2026-11-28T20:00:10+00:00 =====
RSS
  pid=100 name=browser rss_kb=310000
  pid=101 name=zenixservicework rss_kb=700000
OOM_KILL
oom_kill 6
VDEC_WARN
30
EOF
OUT2=$(python3 analyze.py "$TD/diag.jsonl" "$TD/snap.log" 2>/dev/null)
echo "$OUT2" | grep -q 'vdec_delta: 18' && ok "analyze.py: snap vdec_delta" || bad "analyze.py: snap vdec_delta"
echo "$OUT2" | grep -q 'утечки памяти декодера' && ok "analyze.py: snap подпись VDEC" || bad "analyze.py: snap подпись VDEC"
echo "$OUT2" | grep -q 'oom_delta: 1' && ok "analyze.py: snap oom_delta" || bad "analyze.py: snap oom_delta"
echo "$OUT2" | grep -q 'renderer_rss_max_mb: 683' && ok "analyze.py: snap renderer RSS" || bad "analyze.py: snap renderer RSS"

# 5. Windows-приёмник collect.ps1 + run-collect.cmd
python3 -m py_compile check-ps1.py 2>/dev/null && ok "check-ps1.py: py_compile" || bad "check-ps1.py: компиляция"
python3 check-ps1.py collect.ps1 >/dev/null 2>&1 \
  && ok "collect.ps1: статическая проверка (BOM, скобки, маркеры)" \
  || bad "collect.ps1: статическая проверка"
python3 -c "import sys; sys.exit(0 if all(b < 128 for b in open('run-collect.cmd','rb').read()) else 1)" \
  && ok "run-collect.cmd: только ASCII (cmd.exe OEM-кодировка)" || bad "run-collect.cmd: не-ASCII байты"
grep -q 'collect.ps1' run-collect.cmd && ok "run-collect.cmd: вызывает collect.ps1" || bad "run-collect.cmd: нет вызова collect.ps1"
if command -v pwsh >/dev/null 2>&1; then
  PWSH_OUT=$(mktemp -d)
  pwsh -NoProfile -File ./collect.ps1 -Port 18878 -Out "$PWSH_OUT/diag.jsonl" -Www . > "$PWSH_OUT/server.log" 2>&1 &
  PWSH_PID=$!
  sleep 3
  curl -fsS http://127.0.0.1:18878/health >/dev/null 2>&1 \
    && ok "collect.ps1(pwsh): /health" || bad "collect.ps1(pwsh): /health"
  JS=$(curl -fsS http://127.0.0.1:18878/lampa-telemetry.js 2>/dev/null)
  echo "$JS" | grep -q 'http://127.0.0.1:18878/diag' \
    && ok "collect.ps1(pwsh): подстановка адреса приёмника" || bad "collect.ps1(pwsh): подстановка адреса"
  curl -fsS -X POST -H 'Content-Type: text/plain' --data "$BODY" http://127.0.0.1:18878/diag >/dev/null 2>&1 \
    && ok "collect.ps1(pwsh): POST /diag принят" || bad "collect.ps1(pwsh): POST /diag"
  kill $PWSH_PID 2>/dev/null; wait $PWSH_PID 2>/dev/null
  [ -s "$PWSH_OUT/diag.jsonl" ] && ok "collect.ps1(pwsh): jsonl записан" || bad "collect.ps1(pwsh): jsonl пуст"
  rm -rf "$PWSH_OUT"
else
  echo "SKIP collect.ps1 функциональный тест: pwsh недоступен на этом хосте (проверка на ПК: curl http://127.0.0.1:8877/health)"
fi

echo
if [ "$FAIL" -eq 0 ]; then
  echo "verify.sh: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ"
else
  echo "verify.sh: ЕСТЬ ОШИБКИ"
fi
exit $FAIL
