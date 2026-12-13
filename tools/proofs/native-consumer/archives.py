"""Run independent, offline Cargo consumers against the reviewed #148 archives."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tarfile
import tempfile
import tomllib

from run import CORE, META, HERE, REPO, native_tools

REVISION = "7a752080e445caf33c6d2511a512fb30a0003fd6"
ARCHIVES = {
    CORE: ("0.0.0", "982331724179eef9f231cef7785a804cdd09c36170d79552368e66947e1ba73a"),
    META: ("0.0.0", "e807bd238126fdcee541d3b5b2c619899b44c763a14f68f34d29ecb4587579b4"),
}
INDEX = "file:///modeling-candidate-index"
ADAPTER = Path("tools/conformance/rust")
FIXTURES = Path("fixtures/conformance/v1")


def check(actual, expected, label):
    if actual != expected:
        raise ValueError(f"{label}: expected {expected!r}, got {actual!r}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def dependency(name):
    version = ARCHIVES[name][0]
    return f'{name} = {{ version = "={version}", registry = "candidate" }}'


def prepare(work, candidate, rust_bin):
    registry = work / "registry"
    report = json.loads((candidate / "evidence.json").read_bytes())
    check(report["sourceRevision"], REVISION, "candidate source")
    for name, (version, digest) in ARCHIVES.items():
        filename = f"{name}-{version}.crate"
        for path in (Path(filename), Path("index/mo/de") / name):
            dest = registry / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(candidate / "registry" / path, dest)
        check(sha((registry / filename).read_bytes()), digest, filename)
        check(report["packages"][name]["sha256"], digest, "staging evidence")

    inputs = work / "inputs"
    inputs.mkdir()
    with tempfile.TemporaryFile() as output:
        subprocess.run(
            [
                "git",
                "archive",
                REVISION,
                str(FIXTURES),
                str(ADAPTER / "src"),
                str(ADAPTER / "Cargo.toml"),
                str(ADAPTER / "Cargo.lock"),
                "tools/proofs/native-consumer/main.rs",
            ],
            cwd=REPO,
            stdout=output,
            check=True,
        )
        output.seek(0)
        with tarfile.open(fileobj=output) as archive:
            archive.extractall(inputs, filter="data")

    # Only the test adapter needs crates.io packages. Prepare its locked tooling
    # once, before the products are installed in isolated homes.
    original_lock = (inputs / ADAPTER / "Cargo.lock").read_bytes()
    check((REPO / ADAPTER / "Cargo.lock").read_bytes(), original_lock, "adapter vendor lock")
    subprocess.run(
        [
            rust_bin / "cargo",
            "vendor",
            "--frozen",
            "--manifest-path",
            str(ADAPTER / "Cargo.toml"),
            str(work / "vendor"),
        ],
        cwd=REPO,
        stdout=subprocess.DEVNULL,
        check=True,
    )
    crate_tools = {
        p["name"]: p for p in tomllib.loads(original_lock.decode())["package"] if "source" in p
    }
    (inputs / ADAPTER / "Cargo.lock").unlink()
    manifest = inputs / ADAPTER / "Cargo.toml"
    content = manifest.read_text()
    for name in ARCHIVES:
        old = f'{name} = {{ path = "../../../crates/{name}" }}'
        check(content.count(old), 1, "original adapter dependency")
        content = content.replace(old, dependency(name))
    manifest.write_text(content)

    for name, deps, main in [
        ("core-only", [CORE], HERE / "core.rs"),
        ("native-proof", [CORE, META], inputs / "tools/proofs/native-consumer/main.rs"),
    ]:
        app = inputs / name
        (app / "src").mkdir(parents=True)
        shutil.copyfile(main, app / "src/main.rs")
        (app / "Cargo.toml").write_text(
            f'[package]\nname = "{name}"\nversion = "0.0.0"\nedition = "2024"\n[dependencies]\n'
            + "".join(dependency(d) + "\n" for d in deps)
        )
    data = dict(json.loads((inputs / FIXTURES / "inputs.json").read_bytes()))
    (inputs / "native-proof/empty.json").write_bytes(bytes.fromhex(data["emptyEnvelopeHex"]))
    config = inputs / ".cargo/config.toml"
    config.parent.mkdir()
    config.write_text(
        f"""[registries.candidate]
index = "{INDEX}"
[source.candidate]
registry = "{INDEX}"
replace-with = "retained"
[source.retained]
local-registry = {json.dumps(str(registry))}
[source.crates-io]
replace-with = "fixture-tools"
[source.fixture-tools]
directory = {json.dumps(str(work / "vendor"))}
"""
    )
    return crate_tools


def verify_resolution(app, metadata, env, vendor, crate_tools):
    lock = tomllib.loads((app / "Cargo.lock").read_text())
    locked = {p["name"]: p for p in lock["package"]}
    names = {p["id"]: p["name"] for p in metadata["packages"]}
    edges = {
        names[n["id"]]: sorted(names[d] for d in n["dependencies"])
        for n in metadata["resolve"]["nodes"]
    }
    root = names[metadata["resolve"]["root"]]
    expected = {CORE: [], root: [CORE]}
    if root != "core-only":
        expected[META] = [CORE]
        expected[root].append(META)
    if root == "modeling-conformance":
        expected[root].extend(["serde", "serde_json"])
        for name, pkg in crate_tools.items():
            check(locked[name], pkg, f"pinned fixture tool {name}")
            expected[name] = sorted(pkg.get("dependencies", []))
    check(edges, expected, root + " dependency graph")
    for pkg in metadata["packages"]:
        name = pkg["name"]
        manifest = Path(pkg["manifest_path"]).resolve(strict=True)
        if name == root:
            check(manifest, app / "Cargo.toml", "application manifest")
            continue
        if name in ARCHIVES:
            version, digest = ARCHIVES[name]
            check(
                (pkg["version"], pkg["source"], locked[name]["checksum"]),
                (version, "registry+" + INDEX, digest),
                name + " identity",
            )
            base = Path(env["CARGO_HOME"]) / "registry/src"
        else:
            base = vendor
        if not manifest.is_relative_to(base):
            raise ValueError(f"{name} resolved outside {base}: {manifest}")
    return edges


def replay(binary, app, env, corpus):
    manifest = json.loads((corpus / "manifest.json").read_bytes())
    reports = {}
    for label, args, exit_code in [
        ("baseline", [], 0),
        ("negativeControl", ["--negative-control"], 1),
    ]:
        result = subprocess.run([binary, *args], cwd=app, env=env, stdout=subprocess.PIPE)
        check(result.returncode, exit_code, label + " exit")
        report = json.loads(result.stdout)
        check(report["fixtureVersion"], 1, "fixture version")
        if args:
            cases = report["cases"]
            check(len(cases), 1, "negative case count")
            case = cases[0]
            check(
                (case["suite"], case["id"], case["status"]),
                (manifest["negativeControl"], "deliberately-wrong-identity", "mismatched"),
                label,
            )
            if 'actual "001", expected "1"' not in case["reason"]:
                raise ValueError(f"Unexpected negative diagnostic: {case}")
        else:
            expected = [
                (suite, c["id"], "passed")
                for suite in manifest["suites"]
                for c in json.loads((corpus / suite).read_bytes())
            ]
            check(len(expected), 47, "v1 case count")
            check([(c["suite"], c["id"], c["status"]) for c in report["cases"]], expected, label)
        check(
            report["summary"],
            {"passed": 0 if args else 47, "mismatched": int(bool(args)), "unsupported": 0},
            label + " counts",
        )
        reports[label] = report
    return reports


def install(work, label, tools, crate_tools, locks):
    root = work / label
    shutil.copytree(work / "inputs", root)
    results = {}
    for rel in (Path("core-only"), Path("native-proof"), ADAPTER):
        app = root / rel
        home = root / "homes" / rel.name
        home.mkdir(parents=True)
        env = {
            "HOME": str(home),
            "CARGO_HOME": str(home / "cargo"),
            "PATH": str(tools),
            "CARGO_NET_OFFLINE": "true",
            "CARGO_TARGET_DIR": str(root / "target"),
        }

        def cargo(*args):
            return subprocess.check_output(["cargo", *args], env=env, cwd=app)

        lock = app / "Cargo.lock"
        if label == "first":
            cargo("generate-lockfile", "--offline")
            locks[rel] = lock.read_bytes()
        else:
            lock.write_bytes(locks[rel])
        metadata = json.loads(cargo("metadata", "--frozen", "--format-version", "1"))
        edges = verify_resolution(app, metadata, env, work / "vendor", crate_tools)
        cargo("build", "--release", "--frozen")
        check(lock.read_bytes(), locks[rel], "consumer lockfile")
        name = next(
            p["name"] for p in metadata["packages"] if p["id"] == metadata["resolve"]["root"]
        )
        binary = root / "target/release" / name
        if rel == ADAPTER:
            results.update(replay(binary, app, env, root / FIXTURES))
        else:
            subprocess.run([binary], cwd=app, env=env, check=True)
        results[name] = {
            "status": "passed",
            "edges": edges,
            "lockSha256": sha(locks[rel]),
            "mainSourceSha256": sha((app / "src/main.rs").read_bytes()),
        }
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", type=Path, default=REPO / "dist/crate-candidates" / REVISION)
    parser.add_argument("--rust-bin", type=Path, default=Path("/opt/homebrew/opt/rust/bin"))
    parser.add_argument(
        "--report", type=Path, default=REPO / "dist/proofs/native-archive-consumer.json"
    )
    args = parser.parse_args()
    check((platform.mac_ver()[0], platform.machine()), ("27.2.1", "arm64"), "proof platform")
    with tempfile.TemporaryDirectory(prefix="modeling-archive-consumer-") as directory:
        work = Path(directory).resolve()
        if work.is_relative_to(REPO):
            raise ValueError("Select a temporary directory outside the checkout")
        tools = native_tools(work, args.rust_bin)
        env = {"HOME": str(work), "PATH": str(tools)}

        def version(*args):
            return subprocess.check_output(args, cwd=work, env=env, text=True).strip()

        compiler, cargo = version("rustc", "-vV"), version("cargo", "-vV")
        for details in (compiler, cargo):
            if (
                "release: 1.100.1" not in details.splitlines()
                or "host: aarch64-apple-darwin" not in details.splitlines()
            ):
                raise ValueError(f"Unexpected toolchain: {details}")
        sdk = version("xcrun", "--show-sdk-version")
        check(sdk, "27.2", "macOS SDK")
        crate_tools = prepare(work, args.candidate, args.rust_bin.resolve())
        locks = {}
        first = install(work, "first", tools, crate_tools, locks)
        second = install(work, "reinstall", tools, crate_tools, locks)
        check(second, first, "locked reinstall")
        tree = subprocess.check_output(
            ["git", "rev-parse", f"{REVISION}:{FIXTURES}"], cwd=REPO, text=True
        ).strip()
        report = {
            "sourceRevision": REVISION,
            "fixtureTree": tree,
            "macOS": platform.mac_ver()[0],
            "sdk": sdk,
            "rustc": compiler.splitlines()[0],
            "cargo": cargo.splitlines()[0],
            "target": "aarch64-apple-darwin",
            "linkerDriver": version("cc", "--version").splitlines()[0],
            "archives": {n: {"version": v, "sha256": d} for n, (v, d) in ARCHIVES.items()},
            "lockedReinstallMatched": True,
            **first,
        }
    args.report.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=args.report.parent, delete=False) as out:
        json.dump(report, out, indent=2)
        out.write("\n")
    os.replace(out.name, args.report)
    print(
        f"First install and locked reinstall passed 47 cases and detected the deliberate mismatch. {args.report}"
    )


if __name__ == "__main__":
    main()
