#!/usr/bin/env python3
"""check-ps1.py — статическая проверка PowerShell-скрипта без интерпретатора.

Что проверяет (эвристика, не полный парсер):
  - UTF-8 BOM в начале (нужен powershell.exe 5.1 для кириллицы);
  - баланс скобок () {} [] вне строк и комментариев;
  - отсутствие незакрытых блочных комментариев <# #> и строк;
  - обязательные маркеры комплекта: токен __DIAG_COLLECTOR_URL__ ровно 1 раз,
    endpoints /health, /diag, TcpListener (не HttpListener — без urlacl).

Использование: python3 check-ps1.py collect.ps1
Код выхода 0 — проверки пройдены.
"""
import re
import sys

PAIRS = {"(": ")", "[": "]", "{": "}"}
OPEN = set(PAIRS)
CLOSE = set(PAIRS.values())


def strip_ps(text):
    """Убирает комментарии и строки, возвращает (остаток, список ошибок, текст без комментариев)."""
    out = []
    no_comments = []
    errors = []
    i, n = 0, len(text)
    state = "code"  # code | block_comment | line_comment | sq | dq
    line = 1
    while i < n:
        c = text[i]
        if c == "\n":
            line += 1
        if state == "code":
            if c == "<" and text.startswith("<#", i):
                state = "block_comment"
                i += 2
                continue
            if c == "#":
                state = "line_comment"
                i += 1
                continue
            if c == "'":
                state = "sq"
                no_comments.append(c)
                i += 1
                continue
            if c == '"':
                state = "dq"
                no_comments.append(c)
                i += 1
                continue
            out.append((c, line))
            no_comments.append(c)
            i += 1
        elif state == "block_comment":
            if text.startswith("#>", i):
                state = "code"
                i += 2
            else:
                i += 1
        elif state == "line_comment":
            if c == "\n":
                state = "code"
                out.append((c, line - 1))
                no_comments.append(c)
            i += 1
        elif state == "sq":
            no_comments.append(c)
            if c == "'":
                if i + 1 < n and text[i + 1] == "'":
                    no_comments.append("'")
                    i += 2
                    continue
                state = "code"
            i += 1
        elif state == "dq":
            no_comments.append(c)
            if c == "`":  # backtick-escape внутри двойных кавычек
                no_comments.append(text[i + 1] if i + 1 < n else "")
                i += 2
                continue
            if c == '"':
                state = "code"
            i += 1
    if state == "block_comment":
        errors.append("незакрытый блочный комментарий <#")
    if state in ("sq", "dq"):
        errors.append("незакрытая строка (state=%s)" % state)
    return out, errors, "".join(no_comments)


def check_brackets(chars):
    stack = []
    for c, line in chars:
        if c in OPEN:
            stack.append((c, line))
        elif c in CLOSE:
            if not stack:
                return "закрывающая '%s' без открывающей (строка %d)" % (c, line)
            o, oline = stack.pop()
            if PAIRS[o] != c:
                return "'%s' (строка %d) закрыта '%s' (строка %d)" % (o, oline, c, line)
    if stack:
        o, oline = stack[-1]
        return "незакрытая '%s' со строки %d" % (o, oline)
    return None


def main():
    path = sys.argv[1]
    raw = open(path, "rb").read()
    ok = True
    if raw[:3] == b"\xef\xbb\xbf":
        print("OK   BOM: UTF-8 с меткой, powershell.exe 5.1 прочитает кириллицу")
    else:
        print("FAIL BOM: нет UTF-8 BOM — кириллица сломается в PowerShell 5.1")
        ok = False
    text = raw.decode("utf-8-sig")
    chars, errors, code = strip_ps(text)
    for e in errors:
        print("FAIL %s" % e)
        ok = False
    if not errors:
        print("OK   строки и комментарии закрыты")
    br = check_brackets(chars)
    if br:
        print("FAIL скобки: %s" % br)
        ok = False
    else:
        print("OK   баланс скобок () {} []")
    if code.count("__DIAG_COLLECTOR_URL__") == 1:
        print("OK   токен __DIAG_COLLECTOR_URL__ ровно 1 раз")
    else:
        print("FAIL токен __DIAG_COLLECTOR_URL__ встречается %d раз"
              % code.count("__DIAG_COLLECTOR_URL__"))
        ok = False
    for marker, desc in [
        ("TcpListener", "TcpListener (без urlacl/admin)"),
        ("'/health'", "endpoint /health"),
        ("'/diag'", "endpoint /diag"),
        ("UnescapeDataString", "декод beacon"),
        ("Get-NetIPAddress", "определение LAN IP"),
    ]:
        if marker in code:
            print("OK   маркер: %s" % desc)
        else:
            print("FAIL маркер отсутствует: %s" % desc)
            ok = False
    if re.search(r"HttpListener", code):
        print("FAIL HttpListener — требует netsh urlacl/admin, недопустимо")
        ok = False
    else:
        print("OK   HttpListener не используется")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
