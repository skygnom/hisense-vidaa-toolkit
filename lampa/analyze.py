#!/usr/bin/env python3
"""analyze.py — сводный отчёт по телеметрии Lampa + снимкам tv-snap.sh.

    python3 analyze.py diag.jsonl [snap.log] [--md]

Читает журнал collect.py (каждая строка — {"batch":[...]} либо {"raw":...}),
строит таймлайн воспроизведения и печатает:
  - как росли JS-куча, медиабуфер (buffered), затыки;
  - точку остановки и что было вокруг неё;
  - подсказки-подписи (memory pressure / разбухание буфера / декодер / сеть).
При переданном snap.log дополнительно вытаскивает ряды VDEC_WARN, RSS
рендерера и oom_kill и соотносит их с моментом остановки по времени хоста.

Вывод — текст; с --md оформление в Markdown. Только stdlib.
"""
import argparse
import json
import re
import sys
from collections import Counter


def load_records(path):
    recs = []
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            batch = obj.get("batch")
            if isinstance(batch, list):
                recs.extend(r for r in batch if isinstance(r, dict))
            elif "raw" in obj:
                recs.append({"type": "raw", "data": {"raw": obj["raw"][:120]},
                             "ts": obj.get("_recv")})
    return recs


def fmt_mb(v):
    return "?" if v is None else str(v)


def summarize(records):
    out = {"sessions": [], "hints": []}
    by_session = {}
    for r in records:
        by_session.setdefault(r.get("s", "?"), []).append(r)
    for sid, recs in sorted(by_session.items()):
        samples = [r for r in recs if r.get("type") == "sample" and isinstance(r.get("data"), dict)]
        # записи с состоянием плеера: sample и события — для максимумов heap/frames/buffer
        states = [r for r in recs if isinstance(r.get("data"), dict) and "t" in r["data"]]
        events = Counter(r.get("type") for r in recs if str(r.get("type", "")).startswith("event-"))
        cleanups = [r for r in recs if r.get("type") == "cleanup-gc"]
        switches = [r for r in recs if r.get("type") == "video-switch"]
        boot = next((r for r in recs if r.get("type") == "boot"), None)
        s = {"id": sid, "n_records": len(recs), "n_samples": len(samples),
             "events": dict(events), "n_cleanups": len(cleanups),
             "n_switches": len(switches)}
        if boot:
            b = boot.get("data", {})
            s["boot"] = {
                "ts": boot.get("ts"),
                "ua": b.get("ua", "")[:120],
                "mem": b.get("mem"),
                "gcExposed": b.get("gcExposed"),
                "cleanup": b.get("cleanup"),
                "collector": b.get("collector"),
            }
        if samples:
            first, last = samples[0], samples[-1]
            s["t_first"] = first.get("ts")
            s["t_last"] = last.get("ts")
            pos = [d.get("t") for d in (x.get("data", {}) for x in samples)]
            s["pos_first"] = pos[0]
            s["pos_last"] = pos[-1]
            s["pos_max"] = max(pos) if pos else None
            ahead = [d.get("buffered", {}).get("ahead") for d in
                     (x.get("data", {}) for x in states)]
            ahead = [a for a in ahead if a is not None]
            s["ahead_max"] = max(ahead) if ahead else None
            s["ahead_last"] = ahead[-1] if ahead else None
            total_b = [d.get("buffered", {}).get("total") for d in
                       (x.get("data", {}) for x in states)]
            total_b = [a for a in total_b if a is not None]
            s["buffered_total_max"] = max(total_b) if total_b else None
            heap = [d.get("mem", {}).get("usedMB") if d.get("mem") else None
                    for d in (x.get("data", {}) for x in states)]
            heap = [h for h in heap if h is not None]
            s["heap_first"] = heap[0] if heap else None
            s["heap_last"] = heap[-1] if heap else None
            s["heap_max"] = max(heap) if heap else None
            limits = [d.get("mem", {}).get("limitMB") if d.get("mem") else None
                      for d in (x.get("data", {}) for x in states)]
            limits = [l for l in limits if l]
            s["heap_limit"] = max(limits) if limits else None
            dropped = [d.get("frames", {}).get("dropped") if d.get("frames") else None
                       for d in (x.get("data", {}) for x in states)]
            dropped = [x for x in dropped if x is not None]
            s["dropped_last"] = dropped[-1] if dropped else None
            s["dropped_max"] = max(dropped) if dropped else None
            stuck = [d.get("stuckMs") for d in (x.get("data", {}) for x in samples)]
            stuck = [x for x in stuck if isinstance(x, (int, float))]
            s["stuck_max_ms"] = max(stuck) if stuck else None
            # точка остановки: последний момент роста позиции
            stop_idx = None
            for i in range(len(pos) - 1, 0, -1):
                if pos[i] > pos[i - 1]:
                    stop_idx = i
                    break
            if stop_idx is not None:
                s["stop_ts"] = samples[stop_idx].get("ts")
                d = samples[stop_idx]["data"]
                s["stop_ctx"] = {
                    "pos": d.get("t"),
                    "ahead": d.get("buffered", {}).get("ahead"),
                    "buffered_total": d.get("buffered", {}).get("total"),
                    "heap": (d.get("mem") or {}).get("usedMB"),
                    "rs": d.get("rs"), "ns": d.get("ns"),
                    "dropped": (d.get("frames") or {}).get("dropped"),
                }
            # ошибки плеера
            errs = [r for r in recs if r.get("type") == "event-error"]
            if errs:
                e = errs[-1].get("data", {}).get("error", {})
                s["last_error"] = {"ts": errs[-1].get("ts"),
                                   "code": e.get("code"), "msg": e.get("msg")}
        out["sessions"].append(s)
    return out


def derive_hints(summary):
    hints = []
    for s in summary["sessions"]:
        sid = s["id"]
        heap_max, heap_limit = s.get("heap_max"), s.get("heap_limit")
        if heap_max and heap_limit and heap_max >= 0.9 * heap_limit:
            hints.append(("heap-pressure", sid,
                          f"JS-куча дошла до {heap_max}MB при лимите {heap_limit}MB "
                          "(>=90%) — память JS под давлением близко к остановке"))
        if s.get("ahead_max") and s["ahead_max"] > 120:
            hints.append(("buffer-bloat", sid,
                          f"забуферено вперёд до {s['ahead_max']}c — буфер progressive-потока "
                          "накапливается сверх разумного; данные сидят в медиакэше Chromium"))
        if s.get("dropped_max") and s["dropped_max"] > 50:
            hints.append(("decoder-drops", sid,
                          f"потерянных кадров до {s['dropped_max']} — декодер деградировал "
                          "к остановке (соотнести с VDEC_WARN в snap.log)"))
        err = s.get("last_error")
        if err:
            hints.append(("player-error", sid,
                          f"плеер вернул error code={err.get('code')} "
                          f"(2=сеть, 3=декодирование, 4=источник) в {err.get('ts')}"))
        if s.get("stuck_max_ms") and s["stuck_max_ms"] > 60000:
            hints.append(("long-stall", sid,
                          f"позиция не двигалась {int(s['stuck_max_ms']/1000)}c — остановка "
                          "зафиксирована телеметрией"))
        if not hints and s.get("n_samples"):
            hints.append(("clean", sid, "критических подписей нет"))
    return hints


SNAP_RE = re.compile(r"^===== SNAP host=(\S+) =====$")
VDEC_RE = re.compile(r"^VDEC_WARN$")
OOM_RE = re.compile(r"^oom_kill\s+(\d+)")
RSS_RE = re.compile(r"^\s*pid=(\d+)\s+name=(\S+)\s+rss_kb=(\d+)")


def parse_snap(path):
    snaps = []
    cur = None
    with open(path, encoding="utf-8", errors="replace") as f:
        section = None
        for line in f:
            m = SNAP_RE.match(line)
            if m:
                cur = {"host_ts": m.group(1), "rss": [], "vdec": None, "oom": None}
                snaps.append(cur)
                section = None
                continue
            if cur is None:
                continue
            tag = line.strip()
            if tag in ("VDEC_WARN", "RSS", "OOM_KILL", "NETDEV"):
                section = tag
                continue
            if tag and tag.isupper() and not tag.startswith("pid="):
                section = None
                continue
            if section == "VDEC_WARN":
                try:
                    cur["vdec"] = int(tag)
                except ValueError:
                    pass
                section = None
            elif section == "OOM_KILL":
                mo = OOM_RE.match(tag)
                if mo:
                    cur["oom"] = int(mo.group(1))
                section = None
            elif section == "RSS":
                mo = RSS_RE.match(line)
                if mo:
                    cur["rss"].append({"pid": mo.group(1), "name": mo.group(2),
                                       "rss_kb": int(mo.group(3))})
    return snaps


def snap_hints(snaps):
    out = {}
    if not snaps:
        return out
    vdec = [s["vdec"] for s in snaps if s.get("vdec") is not None]
    if vdec:
        out["vdec_first"] = vdec[0]
        out["vdec_last"] = vdec[-1]
        out["vdec_delta"] = vdec[-1] - vdec[0]
    oom = [s["oom"] for s in snaps if s.get("oom") is not None]
    if oom:
        out["oom_first"] = oom[0]
        out["oom_last"] = oom[-1]
        out["oom_delta"] = oom[-1] - oom[0]
    renderers = {}
    for s in snaps:
        total = sum(r["rss_kb"] for r in s["rss"] if r["name"] == "zenixservicework")
        browsers = sum(r["rss_kb"] for r in s["rss"] if r["name"] == "browser")
        if total or browsers:
            renderers[s["host_ts"]] = {"renderers_mb": total // 1024,
                                       "browser_mb": browsers // 1024}
    if renderers:
        vals = list(renderers.values())
        out["renderer_rss_max_mb"] = max(v["renderers_mb"] for v in vals)
        out["browser_rss_max_mb"] = max(v["browser_mb"] for v in vals)
        out["renderer_ts_max"] = max(renderers,
                                     key=lambda k: renderers[k]["renderers_mb"])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("diag")
    ap.add_argument("snap", nargs="?")
    ap.add_argument("--md", action="store_true")
    a = ap.parse_args()

    records = load_records(a.diag)
    summary = summarize(records)
    summary["hints"] = derive_hints(summary)
    snap_extra = snap_hints(parse_snap(a.snap)) if a.snap else {}

    md = a.md
    h1 = "##" if md else "=="
    print(f"{h1} Отчёт analyze.py: {a.diag}")
    print(f"записей: {len(records)}, сессий: {len(summary['sessions'])}")
    for s in summary["sessions"]:
        print(f"\n{h1} Сессия {s['id']} ({s.get('t_first')} .. {s.get('t_last')})")
        print(f"  samples={s['n_samples']} events={s['events']} "
              f"cleanup-gc={s['n_cleanups']} switches={s['n_switches']}")
        if "boot" in s:
            b = s["boot"]
            print(f"  boot: gcExposed={b['gcExposed']} cleanup={b['cleanup']} "
                  f"mem={b['mem']} collector={b['collector']}")
            print(f"  ua: {b['ua']}")
        print(f"  позиция: {s.get('pos_first')}s -> {s.get('pos_last')}s "
              f"(max {s.get('pos_max')}s)")
        print(f"  buffered: ahead max={s.get('ahead_max')}s, last={s.get('ahead_last')}s, "
              f"total max={s.get('buffered_total_max')}s")
        print(f"  heap: {fmt_mb(s.get('heap_first'))} -> {fmt_mb(s.get('heap_last'))}MB "
              f"(max {fmt_mb(s.get('heap_max'))}MB, limit {fmt_mb(s.get('heap_limit'))}MB)")
        print(f"  dropped frames: last={s.get('dropped_last')} max={s.get('dropped_max')}")
        print(f"  stuck max: {s.get('stuck_max_ms')}ms")
        if "stop_ctx" in s:
            print(f"  СТОП в {s['stop_ts']}: {s['stop_ctx']}")
        if "last_error" in s:
            print(f"  последняя ошибка плеера: {s['last_error']}")
    print(f"\n{h1} Подписи (hints)")
    for kind, sid, text in summary["hints"]:
        print(f"  [{kind}] сессия {sid}: {text}")
    if snap_extra:
        print(f"\n{h1} Снимки TV (tv-snap)")
        for k, v in snap_extra.items():
            print(f"  {k}: {v}")
        if snap_extra.get("vdec_delta", 0) > 0:
            print("  -> VDEC_WARN рос: подпись утечки памяти декодера "
                  "(codec private memory not released)")
        if snap_extra.get("oom_delta", 0) > 0:
            print("  -> oom_kill рос: процесс убивался OOM-киллером")
    verdict_keys = [h[0] for h in summary["hints"]]
    print(f"\n{h1} Вердикт-ключи: {','.join(verdict_keys) if verdict_keys else 'none'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
