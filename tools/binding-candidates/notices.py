"""Collect license evidence from locked crate archives and the pinned Rust distribution."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tomllib

stage_arg, node_lock, wasm_lock = sys.argv[1:]
stage = Path(stage_arg)
pins = json.loads(Path("tools/binding-candidates/inputs.json").read_text())
cache = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo")) / "registry/cache"
packages = {}
for lock in sorted({node_lock, wasm_lock}):
    for package in tomllib.loads(Path(lock).read_text())["package"]:
        if "source" in package:
            packages[package["name"], package["version"]] = package

blocks = []
for (name, version), package in sorted(packages.items()):
    archive = f"{name}-{version}"
    candidates = sorted(cache.glob(f"*/{archive}.crate"))
    path = next((p for p in candidates if hashlib.sha256(p.read_bytes()).hexdigest() == package["checksum"]), None)
    if path is None:
        raise ValueError(f"Fetch the locked crate {archive} before assembly")
    with tarfile.open(path) as source:
        def read(member):
            return source.extractfile(member).read().decode("utf-8")
        manifest = tomllib.loads(read(f"{archive}/Cargo.toml"))["package"]
        files = [m for m in source.getmembers() if m.isfile()
                 and Path(m.name).parent == Path(archive)
                 and re.match(r"^(licen[cs]e|copying|copyright|notice|unlicense)", Path(m.name).name, re.I)]
        texts = [read(m) for m in sorted(files, key=lambda m: m.name)]
        if not texts and manifest.get("repository") == "https://github.com/napi-rs/napi-rs" and manifest["license"] == "MIT":
            texts = [Path("tools/binding-candidates/napi-rs-LICENSE").read_text()]
        if not texts:
            raise ValueError(f"Missing license notice for {archive}")
        blocks.append(f"{archive} — {manifest['license']}\n" + "\n".join(texts))
(stage / "THIRD-PARTY-NOTICES.txt").write_text("\n\n".join(blocks))
rustc = os.environ.get("RUSTC", "rustc")
sysroot = subprocess.check_output([rustc, "--print", "sysroot"], text=True).strip()
docs = Path(os.environ.get("RUST_LIBRARY_DOCS", Path(sysroot) / "share/doc/rust"))
for name, expected in pins["rustLibraryLicenses"].items():
    content = (docs / name).read_bytes()
    if hashlib.sha256(content).hexdigest() != expected:
        raise ValueError(f"Rust library notice changed: {name}")
    dest = stage / "docs/rust" / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(content)
