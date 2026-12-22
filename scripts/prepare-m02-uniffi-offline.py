"""Create a disposable UniFFI directory source from existing locked .crate archives.

Requires Python 3.12+. No Cargo home changes, network requests or dependency updates.
Pass one or more directories containing .crate files. Missing inputs are reported
before extraction. Only regular entries with the expected package prefix are allowed.
"""

import argparse
import hashlib
import json
import re
import tarfile
import tempfile
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def sha256(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", nargs="+", type=Path)
    args = parser.parse_args()
    lock = ROOT / "crypto/platform/uniffi/Cargo.lock"
    packages = tomllib.loads(lock.read_text(encoding="utf-8"))["package"]
    pending = []
    missing = []
    for package in packages:
        if "source" not in package:
            continue
        stem = f"{package['name']}-{package['version']}"
        if (package["source"] != "registry+https://github.com/rust-lang/crates.io-index"
                or not re.fullmatch(r"[A-Za-z0-9_+.-]+", stem)):
            raise SystemExit("Unsupported lock source or archive name")
        filename = stem + ".crate"
        expected = package["checksum"]
        for directory in args.archives:
            archive = directory / filename
            if archive.is_file() and sha256(archive) == expected:
                pending.append((stem, archive, expected))
                break
        else:
            missing.append(filename)
    if missing:
        raise SystemExit("Missing or mismatched archives: " + ", ".join(missing))

    runtime = ROOT / "runtime"
    runtime.mkdir(exist_ok=True)
    if runtime.resolve() != runtime:
        raise SystemExit("Use a local runtime directory")
    scratch = Path(tempfile.mkdtemp(prefix="m02-uniffi-", dir=runtime))
    vendor = scratch / "vendor"
    vendor.mkdir()
    for stem, archive, expected in pending:
        with archive.open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() != expected:
                raise SystemExit("Archive changed during setup")
            file.seek(0)
            with tarfile.open(fileobj=file, mode="r:gz") as package:
                for entry in package:
                    if (not (entry.isfile() or entry.isdir()) or not entry.name.startswith(stem + "/")
                            or "\\" in entry.name or ".." in entry.name.split("/")):
                        raise SystemExit("Unexpected archive layout")
                    package.extract(entry, path=vendor, filter="data")
        base = vendor / stem
        files = {item.relative_to(base).as_posix(): sha256(item)
                 for item in base.rglob("*") if item.is_file()}
        with (base / ".cargo-checksum.json").open("x", encoding="utf-8") as manifest:
            json.dump({"files": files, "package": expected}, manifest, sort_keys=True)
    config = scratch / "source.toml"
    config.write_text('[source.crates-io]\nreplace-with="local"\n[source.local]\ndirectory='
                      + json.dumps(vendor.as_posix(), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Verified {len(pending)} archives for {sha256(lock)}")
    print(config)


if __name__ == "__main__":
    main()
