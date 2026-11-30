#!/usr/bin/env python3
"""Validate a patched Evergreen libcobalt.so (and its slot) for Hisense Q0924.

Checks everything the stock loader (bin/youtube) is known to enforce, plus
the structural requirements from starboard/loader_app/slot_management.cc:

  1. ELF 32-bit ARM, ET_DYN, hard-float ABI (matches loader sabi).
  2. Exports GetEvergreenSabiString / GetCobaltUserAgentString /
     SbEventHandle (loader resolves all three; sabi check is fatal).
  3. Every undefined Sb* symbol exists in the loader's exported-symbol
     string table (elf_loader resolves by name; a miss aborts the load).
  4. The embedded sabi JSON equals the loader's sabi JSON.
  5. Slot manifest version >= system image manifest version, or the loader
     rolls forward to slot 0 and the patched build never runs
     (slot_management.cc CompareEvergreenVersion).
  6. Slot layout: lib/libcobalt.so, non-empty content/, app_key_*.good
     present, no app_key_*.bad (slot_management.cc AdoptInstallation /
     CheckBadFileExists).

Usage:
    validate_build.py --libcobalt out/.../libcobalt.so \
        --loader q0924-stock/app/bin/youtube \
        --manifest package/manifest.json \
        --system-manifest q0924-stock/res/manifest.json \
        [--slot-dir staged_slot] [--verbose]

Exit code 0 only if every check passes.
"""

import argparse
import json
import os
import re
import struct
import subprocess
import sys

SABI_RE = re.compile(rb'\{"alignment_char".*?"word_size":\d+\}')
SB_SYM_RE = re.compile(r"Sb[A-Z][A-Za-z0-9]+$")

failures = []


def report(ok: bool, name: str, detail: str = "") -> None:
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail else ""))
    if not ok:
        failures.append(name)


def run_readelf(args, path):
    return subprocess.run(
        ["readelf"] + args + [path], capture_output=True, text=True
    ).stdout


def dyn_syms(path: str, defined: bool):
    out = run_readelf(["--dyn-syms", "-W"], path)
    syms = set()
    for line in out.splitlines():
        cols = line.split()
        if len(cols) < 8 or cols[0].rstrip(":").isdigit() is False:
            continue
        if (cols[6] != "UND") == defined and cols[4] == "GLOBAL":
            syms.add(cols[7])
    return syms


def loader_exported_sb(loader_path: str):
    data = open(loader_path, "rb").read()
    names = set(re.findall(rb"Sb[A-Z][A-Za-z0-9]{2,}", data))
    return {n.decode() for n in names}


def extract_sabi(path: str):
    data = open(path, "rb").read()
    m = SABI_RE.search(data)
    return json.loads(m.group(0).decode()) if m else None


def evergreen_key(version: str):
    try:
        return [int(x) for x in version.split(".")]
    except ValueError:
        return None


def version_ge(v1: str, v2: str) -> bool:
    """CompareEvergreenVersion semantics: 1 if v1 newer, -1 if older, 0 if
    same/invalid. We need 'v1 not older than v2'."""
    n1, n2 = evergreen_key(v1), evergreen_key(v2)
    if not n1 or not n2:
        return False
    for a, b in zip(n1, n2):
        if a != b:
            return a > b
    return len(n1) >= len(n2)


def check_elf(path: str) -> None:
    with open(path, "rb") as f:
        ident = f.read(20)
        f.seek(36)
        flags = struct.unpack("<I", f.read(4))[0]
    ok = ident[:4] == b"\x7fELF" and ident[4] == 1 and ident[5] == 1
    report(ok, "ELF32 LSB")
    if not ok:
        return
    e_type, e_machine = struct.unpack("<HH", ident[16:20])
    report(e_type == 3, "ET_DYN (shared object)")
    report(e_machine == 40, "EM_ARM")
    report(bool(flags & 0x400), "hard-float ABI (EF_ARM_ABI_FLOAT_HARD)")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--libcobalt", required=True)
    ap.add_argument("--loader", required=True)
    ap.add_argument("--manifest", required=True, help="slot manifest.json")
    ap.add_argument("--system-manifest", required=True)
    ap.add_argument("--slot-dir")
    args = ap.parse_args()

    check_elf(args.libcobalt)

    exports = dyn_syms(args.libcobalt, defined=True)
    for sym in ("GetEvergreenSabiString", "GetCobaltUserAgentString", "SbEventHandle"):
        report(sym in exports, f"exports {sym}")

    undefined_sb = {s for s in dyn_syms(args.libcobalt, defined=False) if SB_SYM_RE.match(s)}
    loader_sb = loader_exported_sb(args.loader)
    missing = sorted(undefined_sb - loader_sb)
    report(not missing, "undefined Sb* symbols covered by loader",
           f"{len(undefined_sb)} needed, missing: {missing or 'none'}")

    lib_sabi = extract_sabi(args.libcobalt)
    loader_sabi = extract_sabi(args.loader)
    report(lib_sabi is not None, "libcobalt embeds a sabi JSON")
    report(loader_sabi is not None, "loader embeds a sabi JSON")
    if lib_sabi and loader_sabi:
        report(lib_sabi == loader_sabi, "sabi JSON identical",
               "" if lib_sabi == loader_sabi else
               f"diff keys: {[k for k in set(lib_sabi) | set(loader_sabi) if lib_sabi.get(k) != loader_sabi.get(k)]}")

    slot_ver = json.load(open(args.manifest))["version"]
    sys_ver = json.load(open(args.system_manifest))["version"]
    report(version_ge(slot_ver, sys_ver),
           f"slot manifest version {slot_ver} >= system {sys_ver}")

    if args.slot_dir:
        d = args.slot_dir
        lib = os.path.join(d, "lib", "libcobalt.so")
        lz4 = os.path.join(d, "lib", "libcobalt.lz4")
        report(os.path.isfile(lib) or os.path.isfile(lz4),
               "slot has lib/libcobalt.so[.lz4]")
        report(not (os.path.isfile(lib) and os.path.isfile(lz4)),
               "slot does not mix .so and .lz4")
        content = os.path.join(d, "content")
        report(os.path.isdir(content) and len(os.listdir(content)) > 0,
               "slot content/ is present and non-empty")
        entries = os.listdir(d) if os.path.isdir(d) else []
        report(any(e.startswith("app_key_") and e.endswith(".good") for e in entries),
               "slot has an app_key_*.good file")
        report(not any(e.endswith(".bad") for e in entries),
               "slot has no .bad marker")

    print()
    if failures:
        print(f"{len(failures)} check(s) FAILED")
        return 1
    print("all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
