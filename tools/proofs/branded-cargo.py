"""Rehearse #240 in a disposable export. Never edit the checkout or publish."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import tomllib

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs/proofs/branded-240"
SOURCE = "6ee2fc57f90860162492f72c697939b663375409"
REPO = "https://github.com/anarchitects/anarchitecture-modeling"
CORE = "anarchitects-modeling-core"
META = "anarchitects-modeling-metamodel"
VERSION = "0.0.1"
NAMES = {"modeling-core": CORE, "modeling-metamodel": META}
INDEX = "https://github.com/rust-lang/crates.io-index"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run(cwd, *args, **env):
    return subprocess.check_output(args, cwd=cwd, text=True, env={**os.environ, **env}).strip()


def edit(file, before, after):
    text = file.read_text()
    check(text.count(before) == 1, f"Unexpected input in {file}: {before}")
    file.write_text(text.replace(before, after))


def stage(src):
    with tempfile.TemporaryFile() as output:
        subprocess.run(
            [
                "git",
                "archive",
                SOURCE,
                "Cargo.toml",
                "Cargo.lock",
                "rust-toolchain.toml",
                ".cargo",
                "packages",
                "bindings",
                "LICENSE",
                "NOTICE",
            ],
            cwd=ROOT,
            stdout=output,
            check=True,
        )
        output.seek(0)
        with tarfile.open(fileobj=output) as archive:
            archive.extractall(src, filter="data")
    # Keep dependency aliases for the private bindings. Publish the exact
    # branded dependency under its own name in the metamodel manifest.
    edit(
        src / "packages/modeling-metamodel/rust/Cargo.toml", "modeling-core = { path", CORE + " = { path"
    )
    edit(src / "Cargo.toml", "publish = false", 'publish = ["crates-io"]')
    for old, name in NAMES.items():
        crate = src / "packages" / old / "rust"
        edit(src / "Cargo.toml", old + " = { path", old + ' = { package = "' + name + '", path')
        description = (
            "Model identities and structural validation"
            if name == CORE
            else "Model profiles, semantic validation and portable documents"
        )
        edit(
            crate / "Cargo.toml",
            f'name = "{old}"',
            f"""name = "{name}"
description = "{description}"
repository = "{REPO}"
readme = "README.md"
include = ["/src/**/*.rs", "/LICENSE", "/NOTICE", "/README.md"]
autotests = false
autoexamples = false""",
        )

        for filename in ["LICENSE", "NOTICE"]:
            shutil.copyfile(src / filename, crate / filename)
        shutil.copyfile(DOCS / (old.removeprefix("modeling-") + ".md"), crate / "README.md")
        # Switch Rust import paths, including rustdoc examples.
        for file in (crate / "src").rglob("*.rs"):
            text = file.read_text()
            file.write_text(
                re.sub(r"\bmodeling_(core|metamodel)\b(?=::| as _;)", r"anarchitects_modeling_\1", text)
            )
    lock = src / "Cargo.lock"
    expected = lock.read_text()
    for old, name in NAMES.items():
        expected = expected.replace(f'"{old}"', f'"{name}"')
    run(src, "cargo", "metadata", "--offline", "--format-version", "1")

    def packages(text):
        return sorted(tomllib.loads(text)["package"], key=lambda p: (p["name"], p["version"]))

    check(packages(lock.read_text()) == packages(expected), "unexpected resolution change")
    # Model the two build drivers' lookup and receipt changes in the export only.
    for old, name in NAMES.items():
        edit(src / "bindings/cargo-workspace.mjs", f"manifests['{old}']", f"manifests['{name}']")
    wasm = src / "bindings/wasm/build.mjs"
    edit(wasm, "dirname(manifests[name])", "dirname(manifests['anarchitects-' + name])")
    edit(wasm, "semanticCrate: name,", "semanticCrate: 'anarchitects-' + name,")


def inspect(src, registry, old, name, hashes):
    stem = f"{name}-{VERSION}"
    archive = registry / (stem + ".crate")
    checksum = sha(archive.read_bytes())
    check(checksum == sha((registry.parent / archive.name).read_bytes()), name + " exported archive")
    entry = json.loads((registry / "index/an/ar" / name).read_bytes())
    check((entry["name"], entry["vers"], entry["cksum"]) == (name, VERSION, checksum), name + " index")
    crate = src / "packages" / old / "rust"
    expected = {p.relative_to(crate).as_posix(): p.read_bytes() for p in (crate / "src").rglob("*.rs")}
    expected["Cargo.toml.orig"] = (crate / "Cargo.toml").read_bytes()
    expected["README.md"] = (DOCS / (old.removeprefix("modeling-") + ".md")).read_bytes()
    for path in ("LICENSE", "NOTICE"):
        expected[path] = (src / path).read_bytes()
    with tarfile.open(archive) as tar:
        files = tar.getmembers()
        check(all(f.isfile() for f in files), stem + " non-file member")
        check(
            sorted(f.name for f in files)
            == sorted(f"{stem}/{p}" for p in [*expected, "Cargo.toml", "Cargo.lock"]),
            stem + " inventory",
        )
        packed = {f.name.split("/", 1)[1]: tar.extractfile(f).read() for f in files}
    check(all(packed[key] == data for key, data in expected.items()), stem + " member contents")
    manifest = tomllib.loads(packed["Cargo.toml"].decode())
    pkg = manifest["package"]
    check(
        (
            pkg["name"],
            pkg["version"],
            pkg["edition"],
            pkg["license"],
            pkg["repository"],
            pkg["readme"],
            pkg["publish"],
        )
        == (name, VERSION, "2024", "Apache-2.0", REPO, "README.md", ["crates-io"]),
        stem + " metadata",
    )
    check(pkg["description"] and manifest["lib"]["name"] == name.replace("-", "_"), stem + " library")
    deps = {CORE: {"version": "=" + VERSION}} if name == META else {}
    check(manifest.get("dependencies", {}) == deps, stem + " dependency")
    edges = [(d["name"], d["req"], d["registry"]) for d in entry["deps"]]
    check(edges == ([(CORE, "=" + VERSION, INDEX)] if name == META else []), stem + " index edges")
    locked = tomllib.loads(packed["Cargo.lock"].decode())["package"]
    expected_lock = [{"name": name, "version": VERSION}]
    if name == META:
        expected_lock[0]["dependencies"] = [CORE]
        expected_lock.insert(
            0,
            {"name": CORE, "version": VERSION, "source": "registry+" + INDEX, "checksum": hashes[CORE]},
        )
    check(locked == expected_lock, stem + " packed lock")
    hashes[name] = checksum
    print(stem, len(files), checksum, flush=True)
    return packed["README.md"].decode()


def example(readme, language):
    (block,) = re.findall(r"^```" + language + r"\n(.*?)^```", readme, re.M | re.S)
    return block.strip()


def consumer(work, label, registry, deps, code, output, hashes):
    app = work / label
    (app / "src").mkdir(parents=True)
    (app / ".cargo").mkdir()
    (app / ".cargo/config.toml").write_text(
        f"""[source.crates-io]
replace-with = "packed"
[source.packed]
local-registry = {json.dumps(str(registry))}
"""
    )
    (app / "src/main.rs").write_text(code + "\n")
    install(app, deps, output, hashes)
    return app


def install(app, deps, output, hashes):
    label = app.name
    (app / "Cargo.toml").write_text(
        f'[package]\nname = "{label}"\nversion = "0.0.0"\nedition = "2024"\n' + deps + "\n"
    )
    env = {"CARGO_HOME": str(app / "home")}
    run(app, "cargo", "generate-lockfile", "--offline", **env)
    lock = (app / "Cargo.lock").read_bytes()
    resolved = {p["name"]: p for p in tomllib.loads(lock.decode())["package"]}
    check(set(resolved) == {label, *hashes}, label + " dependency closure")
    for name, digest in hashes.items():
        p = resolved[name]
        check(
            (p["version"], p["checksum"], p["source"]) == (VERSION, digest, "registry+" + INDEX),
            name + " resolution",
        )
    if META in resolved:
        check(resolved[META]["dependencies"] == [CORE], "metamodel must resolve branded core")
    check(run(app, "cargo", "run", "--frozen", "--quiet", **env) == output, label + " output")
    check((app / "Cargo.lock").read_bytes() == lock, label + " changed lock")
    print(label, output, flush=True)


def migration(work, registry, legacy, readme, hashes):
    # Only add the old pair after both independent applications passed.
    pins = json.loads((ROOT / "tools/proofs/published/pin.json").read_text())["packages"]
    previous = {}
    (registry / "index/mo/de").mkdir(parents=True)
    for old in NAMES:
        archive = legacy / f"{old}-{VERSION}.crate"
        digest = sha(archive.read_bytes())
        check(digest == pins[old]["cargo"], old + " published hash")
        rows = (legacy / "index/mo/de" / old).read_text().splitlines()
        (entry,) = [row for row in map(json.loads, rows) if row["vers"] == VERSION]
        check(entry["name"] == old and entry["cksum"] == digest, old + " index")
        (registry / "index/mo/de" / old).write_text(json.dumps(entry) + "\n")
        shutil.copyfile(archive, registry / archive.name)
        previous[old] = digest

    deps = example(readme, "toml")
    code = example(readme, "rust").replace("anarchitects_modeling_", "modeling_")
    output = example(readme, "text")
    aliases = "[dependencies]\n" + "\n".join(
        f'{old} = {{ package = "{new}", version = "={VERSION}" }}' for old, new in NAMES.items()
    )
    app = consumer(work, "upgrade", registry, deps.replace("anarchitects-", ""), code, output, previous)
    saved = {path: path.read_bytes() for path in (app / "Cargo.toml", app / "Cargo.lock")}
    install(app, aliases, output, hashes)
    for path, data in saved.items():
        check(path.read_bytes() != data, f"upgrade did not change {path.name}")
        path.write_bytes(data)
    mixed_code = "use modeling_core as _;\n" + example(readme, "rust")
    mixed = consumer(
        work,
        "mixed",
        registry,
        deps + '\nmodeling-core = "=0.0.1"',
        mixed_code,
        output,
        {**hashes, "modeling-core": previous["modeling-core"]},
    )
    # One change to a previously passing program must produce a Rust type mismatch.
    (mixed / "src/main.rs").write_text(
        mixed_code.replace("anarchitects_modeling_core::ModelProfile", "modeling_core::ModelProfile")
    )
    failure = subprocess.run(
        ["cargo", "check", "--frozen", "--message-format=json"],
        cwd=mixed,
        env={**os.environ, "CARGO_HOME": str(mixed / "home")},
        text=True,
        capture_output=True,
    )
    errors = [
        m["message"]
        for m in map(json.loads, failure.stdout.splitlines())
        if m["reason"] == "compiler-message" and m["message"]["level"] == "error"
    ]
    check(
        failure.returncode != 0
        and len(errors) == 1
        and errors[0]["code"]["code"] == "E0308"
        and "ModelProfile" in errors[0]["rendered"],
        "expected mixed ModelProfile rejection",
    )
    print("mixed ModelProfile rejected (E0308)", flush=True)
    check(
        run(
            app,
            "cargo",
            "run",
            "--frozen",
            "--quiet",
            CARGO_HOME=str(work / "rollback"),
            CARGO_TARGET_DIR=str(work / "rollback-target"),
        )
        == output,
        "restored application",
    )
    check(all(path.read_bytes() == data for path, data in saved.items()), "changed rollback files")
    print("Original pair replay passed from saved lock", flush=True)


def bindings(src):
    run(src, "node", "bindings/node/build.mjs")
    for capability in ("core", "metamodel"):
        run(src, "node", "bindings/wasm/build.mjs", capability, RUSTC=os.environ["WASM_RUSTC"])
    # Load the generated modules under Node. This does not exercise a browser.
    smoke = run(
        src,
        "node",
        "--input-type=module",
        "-e",
        """
        import { readFile } from 'node:fs/promises';
        globalThis.fetch = async url => new Response(await readFile(url), {
          headers: { 'Content-Type': 'application/wasm' }
        });
        for (const host of ['node', 'wasm']) {
          const dir = './dist/' + host + '-bindings/';
          const core = await import(dir + 'modeling-core/index.mjs');
          const meta = await import(dir + 'modeling-metamodel/index.mjs');
          if (host === 'wasm') await Promise.all([core.init(), meta.init()]);
          const pack = meta.packReference({ id: 'catalog', version: '1', contractVersion: '1' });
          console.log(host, core.createModelId('001'), pack.id);
        }
    """,
    )
    check(smoke == "node 001 catalog\nwasm 001 catalog", "binding results")
    print(smoke)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--legacy-registry", required=True, type=Path)
    parser.add_argument("--bindings", action="store_true")
    args = parser.parse_args()
    if args.bindings and not os.environ.get("WASM_RUSTC"):
        parser.error("Set WASM_RUSTC to a rustc with the wasm32-unknown-unknown target")
    os.environ["CARGO_NET_OFFLINE"] = "true"
    os.environ.pop("CARGO_TARGET_DIR", None)
    os.environ.pop("CARGO_BUILD_TARGET_DIR", None)
    with tempfile.TemporaryDirectory(prefix="modeling-240-") as directory:
        work = Path(directory).resolve()
        check(not work.is_relative_to(ROOT), "Use a temporary directory outside the checkout")
        src = work / "workspace"
        src.mkdir()
        stage(src)
        run(src, "cargo", "test", "--doc", "--frozen", "-p", CORE, "-p", META)
        home = work / "cargo"
        (home / "registry").mkdir(parents=True)
        cache = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo"))
        (home / "registry/index").symlink_to(cache / "registry/index")
        run(
            src,
            "cargo",
            "package",
            "--frozen",
            "--registry",
            "crates-io",
            "-p",
            CORE,
            "-p",
            META,
            CARGO_HOME=str(home),
        )
        registry = src / "target/package/tmp-registry"
        hashes = {}
        for old, name in NAMES.items():
            readme = inspect(src, registry, old, name, hashes)
            consumer(
                work,
                old,
                registry,
                example(readme, "toml"),
                example(readme, "rust"),
                example(readme, "text"),
                hashes,
            )
        migration(work, registry, args.legacy_registry, readme, hashes)
        if args.bindings:
            bindings(src)


if __name__ == "__main__":
    main()
