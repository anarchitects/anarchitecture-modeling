"""Install the public Rust pair twice with fresh Cargo homes on Apple Silicon."""
import argparse
import json
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import tomllib

from archives import FIXTURES, check, native_environment, sha
from run import CORE, META, HERE, REPO, native_tools

PUBLISHED = HERE.parent / "published"
INDEX = "registry+https://github.com/rust-lang/crates.io-index"


def install(app, tools, packages, *, locked):
    home = app / "home"
    home.mkdir(parents=True)
    cargo_home = home / "cargo"
    env = {**native_environment(home, tools), "CARGO_HOME": str(cargo_home)}

    def run(*args):
        return subprocess.check_output(args, cwd=app, env=env, text=True, timeout=180).strip()

    compiler = run("rustc", "-Vv")
    cargo = run("cargo", "-V")
    check(compiler.split()[1], "1.100.1", "rustc")
    check(cargo.split()[1], "1.100.1", "cargo")
    check("host: aarch64-apple-darwin" in compiler, True, "target")
    (app / "src").mkdir()
    shutil.copyfile(HERE / "main.rs", app / "src/main.rs")
    fixtures = dict(json.loads((REPO / FIXTURES / "inputs.json").read_bytes()))
    (app / "empty.json").write_bytes(bytes.fromhex(fixtures["emptyEnvelopeHex"]))
    (app / "Cargo.toml").write_text(
        '[package]\nname = "registry-consumer"\nversion = "0.1.0"\nedition = "2024"\n[dependencies]\n'
        + "".join(f'{name} = "={packages[name]["cargoVersion"]}"\n' for name in (CORE, META))
    )
    lock = app / "Cargo.lock"
    if locked:
        shutil.copyfile(PUBLISHED / "Cargo.lock", lock)
    else:
        run("cargo", "generate-lockfile")
    expected = (PUBLISHED / "Cargo.lock").read_bytes()
    check(lock.read_bytes(), expected, "consumer lock")
    run("cargo", "fetch", "--locked")
    metadata = json.loads(run("cargo", "metadata", "--frozen", "--format-version", "1"))
    check(
        sorted(p["name"] for p in metadata["packages"]),
        [CORE, META, "registry-consumer"],
        "closure",
    )
    archives = {}
    for pkg in metadata["packages"]:
        name = pkg["name"]
        if name == "registry-consumer":
            continue
        version = packages[name]["cargoVersion"]
        check((pkg["version"], pkg["source"]), (version, INDEX), name)
        manifest = Path(pkg["manifest_path"]).resolve(strict=True)
        check(manifest.is_relative_to(cargo_home / "registry/src"), True, "registry source")
        edges = [(d["name"], d["req"], d["source"]) for d in pkg["dependencies"]]
        check(
            edges,
            [(CORE, "=" + packages[CORE]["cargoVersion"], INDEX)] if name == META else [],
            name,
        )
        (archive,) = (cargo_home / "registry/cache").glob(f"*/{name}-{version}.crate")
        digest = sha(archive.read_bytes())
        check(digest, packages[name]["cargo"], name + " archive")
        (entry,) = [p for p in tomllib.loads(lock.read_text())["package"] if p["name"] == name]
        check(entry["checksum"], digest, name + " checksum")
        archives[name] = {"version": version, "sha256": digest}
    output = run("cargo", "run", "--frozen")
    check(lock.read_bytes(), expected, "unchanged lock")
    return {
        "macOS": platform.mac_ver()[0],
        "sdk": run("xcrun", "--show-sdk-version"),
        "compiler": compiler,
        "cargo": cargo,
        "linker": run("cc", "--version").splitlines()[0],
        "registry": INDEX,
        "archives": archives,
        "lockSha256": sha(expected),
        "checkpoints": {
            file: sha((app / file).read_bytes()) for file in ("small.json", "large.json")
        },
        "output": output,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rust-bin", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument(
        "--recovery", type=Path, help="Also replay the conformance and recovery probes"
    )
    args = parser.parse_args()
    check((platform.system(), platform.machine()), ("Darwin", "arm64"), "platform")
    data = (PUBLISHED / "pin.json").read_bytes()
    check(sha(data), "e7b5152e952ea1b8550b9af0f964a14507306304f70d0175122723995783a9fd", "#207 pin")
    pin = json.loads(data)
    with tempfile.TemporaryDirectory(prefix="published-rust-") as directory:
        work = Path(directory).resolve()
        check(work.is_relative_to(REPO), False, "external consumer")
        tools = native_tools(work, args.rust_bin)
        first = install(work / "first", tools, pin["packages"], locked=False)
        second = install(work / "locked", tools, pin["packages"], locked=True)
        check(second, first, "independent locked reinstall")
        if args.recovery:
            from published_recovery import verify

            verify(work, tools, pin, second["archives"], args.recovery)
    report = {"source": pin["source"], "lockedReinstallMatched": True, **first}
    args.report.parent.mkdir(parents=True, exist_ok=True)
    with args.report.open("x") as out:
        print(json.dumps(report, indent=2), file=out)
    print("Both crates.io installs passed.", args.report)


if __name__ == "__main__":
    main()
