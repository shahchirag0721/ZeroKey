"""Produce the checked-in synthetic corpus without accessing application data."""

import argparse
import base64
import struct
from pathlib import Path


def readback_frame():
    def text(value):
        return struct.pack("<I", len(value)) + value

    # The legacy readback frame has two identical synthetic tickets and profiles.
    ticket = text(b"fixture") + struct.pack("<QQ", 1, 2)
    wrap = text(b"A" * 64) + text(b"A" * 16)
    profile = (
        text(b"argon2id") + text(b"A" * 12)
        + struct.pack("<IIIQI", 8193, 2, 2, 1, 0)
        + wrap * 2 + bytes(8)
    )
    return bytes(4) + ticket * 2 + bytes(4) + profile * 2


def synthetic_corpus():
    kit = b"ZKRECKIT\x01\x01" + bytes(range(28)) + bytes(75)
    readback = readback_frame()
    return {
        "recovery_kit_framing": {
            "v1-frame": kit,
            "truncated": kit[:-1],
            "oversized": kit + b"\0",
            "wrong-magic": b"!" + kit[1:],
            "unsupported-version": kit[:8] + b"\x02" + kit[9:],
            "unsupported-suite": kit[:9] + b"\x02" + kit[10:],
            "header-and-declared-length": struct.pack("<I", len(kit)) + kit[:38],
            "maximum-declared-length": b"\xff" * 4 + kit[:38],
        },
        "personal_vault_readback": {
            "valid-legacy": readback,
            "truncated": readback[:-1],
            "trailing-byte": readback + b"\0",
            "oversized": bytes(2049),
            "unsupported-policy": struct.pack("<I", 2) + readback[4:],
            "maximum-declared-length": readback[:4] + b"\xff" * 4 + readback[8:],
            "cancelled": readback[:58] + struct.pack("<I", 1) + readback[62:],
        },
        "organization_wire": {
            "canonical-item": b"\0e30=",
            "historical-grant": b"\x01\t e30\n",
            "bom-prefixed": b"\x01" + base64.b64encode("\ufeff{}".encode()),
            "truncated": b"\0e",
            "invalid-padding": b"\x01e31=",
            "invalid-decoded-utf8": b"\x01/w==",
            "encode-arbitrary-invalid-utf8": b"\x04\xff",
            "small-output": b"\x11e30=",
            "unsupported-domain": b"\x02e30=",
            "item-at-limit": b"\x08",
            "item-over-limit": b"\x0c",
            "grant-with-outer-padding-at-ingress-limit": b"\x29",
            "grant-over-ingress-limit": b"\x2d",
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent / "seeds"
    count = 0
    size = 0
    corpus = synthetic_corpus()
    if args.check and (not root.is_dir() or {p.name for p in root.iterdir()} != set(corpus)):
        raise SystemExit("Unexpected corpus inventory")
    for target, cases in corpus.items():
        directory = root / target
        if args.check:
            if directory.is_symlink() or not directory.is_dir() or {item.name for item in directory.iterdir()} != set(cases):
                raise SystemExit(f"Unexpected seed inventory for {target}")
        else:
            directory.mkdir(parents=True, exist_ok=True)
        for name, data in cases.items():
            path = directory / name
            if args.check:
                if path.is_symlink() or not path.is_file() or path.read_bytes() != data:
                    raise SystemExit(f"Seed mismatch for {target}/{name}")
            else:
                path.write_bytes(data)
            count += 1
            size += len(data)
    print(f"Synthetic corpus {'verified' if args.check else 'written'}: {count} files, {size} bytes")


if __name__ == "__main__":
    main()
