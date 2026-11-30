#!/usr/bin/env python3
"""collect.py — приёмник телеметрии lampa-telemetry.js (LAN, без внешних зависимостей).

Запуск на любом хосте в LAN телевизора:
    python3 collect.py [--port 8877] [--out diag.jsonl] [--www .]

POST /diag            — принимает JSON {batch:[...]}, дописывает в jsonl
GET  /diag?b=...      — fallback-beacon (тело в query)
GET  /lampa-telemetry.js — отдаёт плагин из --www; токен __DIAG_COLLECTOR_URL__
                        заменяется на http://<Host-заголовок>/diag, так что
                        адрес приёмника править руками не нужно.
GET  /health          — {"ok":true}
CORS: * на всё (odin шлёт cross-origin).
"""
import argparse
import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

OUT = None
WWW = None


def append_line(obj):
    obj["_recv"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    with open(OUT, "a", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False) + "\n")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        if urlparse(self.path).path != "/diag":
            return self._json(404, {"ok": False})
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b""
        try:
            obj = json.loads(raw.decode("utf-8", "replace"))
        except ValueError:
            obj = {"raw": raw.decode("utf-8", "replace")[:4000]}
        append_line(obj)
        self._json(200, {"ok": True})

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/health":
            return self._json(200, {"ok": True})
        if u.path == "/diag":
            b = parse_qs(u.query).get("b", [""])[0]
            if b:
                try:
                    append_line(json.loads(b))
                except ValueError:
                    append_line({"raw": b})
            return self._json(200, {"ok": True})
        # статика для плагина: /lampa-telemetry.js
        name = u.path.lstrip("/")
        if name and "/" not in name and ".." not in name:
            p = os.path.join(WWW, name)
            if os.path.isfile(p):
                with open(p, "rb") as f:
                    body = f.read()
                if name.endswith(".js"):
                    collector = "http://%s/diag" % (self.headers.get("Host") or "127.0.0.1")
                    body = body.replace(b"__DIAG_COLLECTOR_URL__", collector.encode())
                self.send_response(200)
                self._cors()
                ctype = "application/javascript" if name.endswith(".js") else "application/octet-stream"
                self.send_header("Content-Type", ctype)
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
        return self._json(404, {"ok": False})

    def log_message(self, fmt, *args):
        print("%s %s" % (time.strftime("%H:%M:%S"), fmt % args), flush=True)


def main():
    global OUT, WWW
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8877)
    ap.add_argument("--out", default="diag.jsonl")
    ap.add_argument("--www", default=os.path.dirname(os.path.abspath(__file__)))
    a = ap.parse_args()
    OUT, WWW = a.out, a.www
    srv = ThreadingHTTPServer(("0.0.0.0", a.port), Handler)
    print("collect.py: порт %d, журнал %s, статика %s" % (a.port, OUT, WWW), flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
