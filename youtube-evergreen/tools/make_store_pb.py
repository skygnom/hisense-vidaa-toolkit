#!/usr/bin/env python3
"""Read/modify a Cobalt Evergreen installation_store_<app_key>.pb.

Implements cobalt.loader.InstallationStore from
starboard/loader_app/installation_store.proto (proto3, LITE_RUNTIME) in pure
Python:

    message Installation {
      bool is_successful = 1;
      int32 num_tries_left = 2;
      int32 priority = 3;      // 0 == highest
    }
    message InstallationStore {
      repeated Installation installations = 1;
      int32 roll_forward_to_installation = 2;  // -1 == no change
    }

Usage:
    make_store_pb.py --our-index 1 [--input store.pb] [--output new.pb]
    make_store_pb.py --check store.pb

Without --input a fresh 3-slot store is synthesised exactly like
InstallationManager::CreateInstallationStore() (slot 0 successful, 3 tries
everywhere, priorities 0,1,2, roll_forward=-1).
"""

import argparse
import sys

MAX_INSTALLATIONS = 3
IM_MAX_NUM_TRIES = 3


def encode_varint(value: int) -> bytes:
    # int32 fields are sign-extended to 64 bits on the wire when negative.
    if value < 0:
        value += 1 << 64
    out = bytearray()
    while True:
        b = value & 0x7F
        value >>= 7
        if value:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def decode_varint(data: bytes, pos: int):
    shift = 0
    value = 0
    while True:
        if pos >= len(data):
            raise ValueError("truncated varint")
        b = data[pos]
        pos += 1
        value |= (b & 0x7F) << shift
        if not (b & 0x80):
            return value, pos
        shift += 7
        if shift > 70:
            raise ValueError("varint too long")


def parse_installation(data: bytes) -> dict:
    inst = {"is_successful": False, "num_tries_left": 0, "priority": 0}
    pos = 0
    while pos < len(data):
        tag, pos = decode_varint(data, pos)
        field, wire = tag >> 3, tag & 7
        if wire != 0:
            raise ValueError(f"unexpected wire type {wire} in Installation")
        value, pos = decode_varint(data, pos)
        if field == 1:
            inst["is_successful"] = bool(value)
        elif field == 2:
            inst["num_tries_left"] = value - (1 << 64) if value >= 1 << 63 else value
        elif field == 3:
            inst["priority"] = value
        else:
            raise ValueError(f"unknown Installation field {field}")
    return inst


def serialize_installation(inst: dict) -> bytes:
    out = bytearray()
    # proto3 skips default (zero/false) values.
    if inst["is_successful"]:
        out += encode_varint(1 << 3) + encode_varint(1)
    if inst["num_tries_left"]:
        out += encode_varint(2 << 3) + encode_varint(inst["num_tries_left"])
    if inst["priority"]:
        out += encode_varint(3 << 3) + encode_varint(inst["priority"])
    return bytes(out)


def parse_store(data: bytes) -> dict:
    store = {"installations": [], "roll_forward_to_installation": 0}
    pos = 0
    while pos < len(data):
        tag, pos = decode_varint(data, pos)
        field, wire = tag >> 3, tag & 7
        if field == 1 and wire == 2:
            length, pos = decode_varint(data, pos)
            store["installations"].append(
                parse_installation(data[pos : pos + length])
            )
            pos += length
        elif field == 2 and wire == 0:
            value, pos = decode_varint(data, pos)
            store["roll_forward_to_installation"] = (
                value - (1 << 64) if value >= 1 << 63 else value
            )
        else:
            raise ValueError(f"unexpected field {field} wire {wire}")
    return store


def serialize_store(store: dict) -> bytes:
    out = bytearray()
    for inst in store["installations"]:
        body = serialize_installation(inst)
        out += encode_varint(1 << 3 | 2) + encode_varint(len(body)) + body
    rf = store["roll_forward_to_installation"]
    if rf:
        out += encode_varint(2 << 3) + encode_varint(rf)
    return bytes(out)


def fresh_store() -> dict:
    store = {"installations": [], "roll_forward_to_installation": -1}
    for i in range(MAX_INSTALLATIONS):
        store["installations"].append(
            {
                "is_successful": i == 0,
                "num_tries_left": IM_MAX_NUM_TRIES,
                "priority": i,
            }
        )
    return store


def describe(store: dict) -> str:
    lines = [
        f"  roll_forward_to_installation = {store['roll_forward_to_installation']}"
    ]
    for i, inst in enumerate(store["installations"]):
        lines.append(
            f"  installation_{i}: priority={inst['priority']} "
            f"is_successful={inst['is_successful']} "
            f"num_tries_left={inst['num_tries_left']}"
        )
    return "\n".join(lines)


def validate(store: dict) -> None:
    n = len(store["installations"])
    if n != MAX_INSTALLATIONS:
        raise ValueError(f"expected {MAX_INSTALLATIONS} installations, got {n}")
    priorities = sorted(inst["priority"] for inst in store["installations"])
    if priorities != list(range(n)):
        raise ValueError(f"priorities are not a permutation of 0..{n-1}: {priorities}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--input", help="existing installation_store pb")
    ap.add_argument("--output", help="where to write the new pb")
    ap.add_argument("--our-index", type=int, help="slot index to make active")
    ap.add_argument("--check", help="only parse and validate this pb")
    args = ap.parse_args()

    if args.check:
        store = parse_store(open(args.check, "rb").read())
        validate(store)
        print("store OK:")
        print(describe(store))
        return 0

    if args.our_index is None or not args.output:
        ap.error("--our-index and --output are required without --check")
    if not 1 <= args.our_index < MAX_INSTALLATIONS:
        ap.error("--our-index must be 1 or 2 (slot 0 is the system image)")

    if args.input:
        store = parse_store(open(args.input, "rb").read())
        print("input store:")
        print(describe(store))
    else:
        store = fresh_store()
        print("no input given, synthesised fresh store:")
        print(describe(store))

    if len(store["installations"]) != MAX_INSTALLATIONS:
        print(
            f"error: input has {len(store['installations'])} installations, "
            f"expected {MAX_INSTALLATIONS}; refusing to guess",
            file=sys.stderr,
        )
        return 1

    # Give our slot the highest priority (0) and push the others down,
    # preserving their relative order. Tries and success flags are kept.
    order = [args.our_index] + [
        i for i in range(MAX_INSTALLATIONS) if i != args.our_index
    ]
    for prio, idx in enumerate(order):
        store["installations"][idx]["priority"] = prio
    # A slot we have never booted is not successful yet and gets a full set
    # of tries, matching what the updater writes for a fresh installation.
    ours = store["installations"][args.our_index]
    ours["is_successful"] = False
    ours["num_tries_left"] = IM_MAX_NUM_TRIES
    store["roll_forward_to_installation"] = -1

    validate(store)
    blob = serialize_store(store)

    # Roundtrip self-test: what we write must parse back identically.
    if parse_store(blob) != store:
        print("error: serialize/parse roundtrip mismatch", file=sys.stderr)
        return 1

    with open(args.output, "wb") as f:
        f.write(blob)
    print(f"new store written to {args.output} ({len(blob)} bytes):")
    print(describe(store))
    return 0


if __name__ == "__main__":
    sys.exit(main())
