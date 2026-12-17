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

from run import CORE, META, HERE, REPO, native_tools, semantic_names, semantic_roots, workspace_at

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


def dependency(name, archives):
    version = archives[name][0]
    key = name.removeprefix("anarchitects-")
    return f'{key} = {{ package = "{name}", version = "={version}", registry = "candidate" }}'


def prepare(work, candidate, rust_bin, revision, archives, portable, corrected=False):
    registry = work / "registry"
    report = json.loads((candidate / "evidence.json").read_bytes())
    check(report["sourceRevision"], revision, "candidate source")
    workspace = workspace_at(revision)
    names = semantic_names(workspace)
    check(sorted(archives), sorted(names.values()), "archive identities")
    for name, (version, digest) in archives.items():
        filename = f"{name}-{version}.crate"
        for path in (Path(filename), Path("index", name[:2], name[2:4], name)):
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
                revision,
                *(["bindings/portable"] if portable else []),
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
    # Vendor only external packages. The live workspace may already use new
    # local crate names while a historical replay still uses the original pair.
    def external(lock):
        return [p for p in tomllib.loads(lock.decode())["package"] if "source" in p]

    check(external((REPO / ADAPTER / "Cargo.lock").read_bytes()), external(original_lock), "adapter vendor lock")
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
    roots = semantic_roots(workspace)
    for key, name in names.items():
        alias = f'package = "{name}", ' if key != name else ""
        old = f'{key} = {{ {alias}path = "../../../{roots[key]}" }}'
        check(content.count(old), 1, "original adapter dependency")
        content = content.replace(old, dependency(name, archives))
    if portable:
        shutil.copyfile(
            REPO / "tools/binding-parity/recovery.rs", inputs / ADAPTER / "src/recovery.rs"
        )
        content += '\n[[bin]]\nname = "recovery"\npath = "src/recovery.rs"\n'
    if corrected:
        shutil.copyfile(REPO / "tools/binding-parity/typed-recovery.rs", inputs / ADAPTER / "src/typed.rs")
        content += '\n[[bin]]\nname = "typed"\npath = "src/typed.rs"\n'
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
            + "".join(dependency(names[d], archives) + "\n" for d in deps)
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


def verify_resolution(app, metadata, env, vendor, crate_tools, archives):
    lock = tomllib.loads((app / "Cargo.lock").read_text())
    locked = {p["name"]: p for p in lock["package"]}
    names = {p["id"]: p["name"] for p in metadata["packages"]}
    edges = {
        names[n["id"]]: sorted(names[d] for d in n["dependencies"])
        for n in metadata["resolve"]["nodes"]
    }
    root = names[metadata["resolve"]["root"]]
    core, meta = sorted(archives)
    expected = {core: [], root: [core]}
    if root != "core-only":
        expected[meta] = [core]
        expected[root].append(meta)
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
        if name in archives:
            version, digest = archives[name]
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


def native_environment(home, tools):
    env = {"HOME": str(home), "PATH": str(tools)}
    if "DEVELOPER_DIR" in os.environ:
        env["DEVELOPER_DIR"] = os.environ["DEVELOPER_DIR"]
    return env


def install(work, label, tools, crate_tools, locks, archives):
    root = work / label
    shutil.copytree(work / "inputs", root)
    results = {}
    for rel in (Path("core-only"), Path("native-proof"), ADAPTER):
        app = root / rel
        home = root / "homes" / rel.name
        home.mkdir(parents=True)
        env = {
            **native_environment(home, tools),
            "CARGO_HOME": str(home / "cargo"),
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
        edges = verify_resolution(app, metadata, env, work / "vendor", crate_tools, archives)
        cargo("build", "--release", "--frozen")
        check(lock.read_bytes(), locks[rel], "consumer lockfile")
        name = next(
            p["name"] for p in metadata["packages"] if p["id"] == metadata["resolve"]["root"]
        )
        binary = root / "target/release" / name
        if rel == ADAPTER:
            results.update(replay(binary, app, env, root / FIXTURES))
            if (app / "src/recovery.rs").exists():
                results["envelopes"] = json.loads(
                    subprocess.check_output([root / "target/release/recovery"], cwd=app, env=env)
                )
                results["recoveryProbeSha256"] = sha((app / "src/recovery.rs").read_bytes())
            if (app / "src/typed.rs").exists():
                oracle = json.loads((REPO / "tools/binding-parity/oracle.json").read_bytes())
                check(results["envelopes"], oracle["envelopes"], "ordered-data Rust reference bytes")
                results["typedEnvelopes"] = json.loads(subprocess.check_output(
                    [root / "target/release/typed"], cwd=app, env=env,
                    input=json.dumps(results["envelopes"]).encode(),
                ))
                results["typedProbeSha256"] = sha((app / "src/typed.rs").read_bytes())
        else:
            subprocess.run([binary], cwd=app, env=env, check=True)
        results[name] = {
            "status": "passed",
            "edges": edges,
            "lockSha256": sha(locks[rel]),
            "mainSourceSha256": sha((app / "src/main.rs").read_bytes()),
        }
    return results


def verify_semantics(pair, candidate, pin):
    """Match both binary producers' semantic inputs to the independently pinned crates."""
    revision = pin["source"]

    def tracked(*args):
        return subprocess.check_output(["git", *args], cwd=REPO)

    workspace = workspace_at(revision)
    roots = semantic_roots(workspace)
    node_members = []
    for member in workspace["members"]:
        manifest = tomllib.loads(tracked("show", f"{revision}:{member}/Cargo.toml").decode())
        if manifest["package"]["name"] in (CORE + "-node", META + "-node"):
            node_members.append(member)
    paths = (
        tracked(
            "ls-tree", "-r", "--name-only", revision, *roots.values(), *node_members, "bindings/node", "bindings/portable",
            "bindings/cargo-workspace.mjs"
        )
        .decode()
        .splitlines()
    )
    native = sorted(
        {p for p in paths if p.endswith((".rs", ".mjs", "Cargo.toml", "Cargo.lock"))}
        | {"Cargo.toml", "Cargo.lock", ".cargo/config.toml", "rust-toolchain.toml"}
        | {p + "/Cargo.toml" for p in workspace["members"]}
    )
    # The source snapshot is extracted once to avoid a Git process per file.
    with tempfile.TemporaryDirectory() as temp, tempfile.TemporaryFile() as output:
        subprocess.run(
            [
                "git",
                "archive",
                revision,
                *native,
            ],
            cwd=REPO,
            stdout=output,
            check=True,
        )
        output.seek(0)
        with tarfile.open(fileobj=output) as source:
            source.extractall(temp, filter="data")
        hashes = {p: sha((Path(temp) / p).read_bytes()) for p in native}
    fingerprint = sha("".join(p + "\0" + hashes[p] + "\n" for p in native).encode())
    for name, ids in pin["packages"].items():
        receipt = json.loads((pair / name / "assembly.json").read_bytes())
        archive = receipt["artifact"]["file"]
        check(archive, Path(archive).name, "archive filename")
        check(sha((pair / name / archive).read_bytes()), ids["npm"], name + " npm archive")
        check(receipt["source"], revision, name + " source")
        wasm = receipt["builders"]["wasm"]["inputs"]
        for lane, digest in ids["payloads"].items():
            builder = receipt["builders"][lane]
            if lane != "wasm":
                check(builder["sourceSha256"], fingerprint, lane + " compiled inputs")
                check(builder["sourceRevision"], revision, lane + " source revision")
            check(
                builder["artifacts"]["backend_bg.wasm"] if lane == "wasm" else builder["sha256"],
                digest,
                lane,
            )
        for crate in [CORE] if name == CORE else [CORE, META]:
            version = pin["packages"][crate]["cargoVersion"]
            package_name = semantic_names(workspace)[crate]
            check(pin["packages"][crate].get("cargoName", crate), package_name, "pinned Cargo name")
            stem = f"{package_name}-{version}"
            path_to_crate = candidate / "registry" / (stem + ".crate")
            check(sha(path_to_crate.read_bytes()), pin["packages"][crate]["cargo"], stem)
            with tarfile.open(path_to_crate) as package:
                sources = [p for p in hashes if p.startswith(roots[crate] + "/src/")]
                if not sources:
                    raise ValueError(f"No semantic sources found for {crate} at {revision}")
                for path in sources:
                    rel = path.removeprefix(roots[crate] + "/")
                    actual = sha(package.extractfile(f"{stem}/{rel}").read())
                    check(actual, hashes[path], path + " native archive")
                    check(wasm[path], actual, path + " WASM input")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", type=Path, default=None)
    parser.add_argument("--rust-bin", type=Path, default=Path("/opt/homebrew/opt/rust/bin"))
    parser.add_argument(
        "--report", type=Path, default=REPO / "dist/proofs/native-archive-consumer.json"
    )
    parser.add_argument(
        "--binding-pair",
        type=Path,
        help="Verify the exact #152 pair alongside matching Cargo inputs",
    )
    parser.add_argument("--pin", type=Path, help="Corrected candidate identity including both Cargo archives")
    args = parser.parse_args()
    if args.pin and not args.binding_pair:
        parser.error("--pin requires --binding-pair")
    revision, archives = REVISION, ARCHIVES
    if args.binding_pair:
        pin = json.loads((args.pin or REPO / "tools/binding-parity/candidate.json").read_bytes())
        revision = pin["source"]
        archives = {p.get("cargoName", name): (p["cargoVersion"], p["cargo"]) for name, p in pin["packages"].items()}
    candidate = args.candidate or REPO / "dist/crate-candidates" / revision
    if args.binding_pair:
        verify_semantics(args.binding_pair, candidate, pin)
    check((platform.mac_ver()[0], platform.machine()), ("27.2.1", "arm64"), "proof platform")
    with tempfile.TemporaryDirectory(prefix="modeling-archive-consumer-") as directory:
        work = Path(directory).resolve()
        if work.is_relative_to(REPO):
            raise ValueError("Select a temporary directory outside the checkout")
        tools = native_tools(work, args.rust_bin)
        env = native_environment(work, tools)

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
        crate_tools = prepare(
            work, candidate, args.rust_bin.resolve(), revision, archives, bool(args.binding_pair), bool(args.pin)
        )
        locks = {}
        first = install(work, "first", tools, crate_tools, locks, archives)
        second = install(work, "reinstall", tools, crate_tools, locks, archives)
        check(second, first, "locked reinstall")
        tree = subprocess.check_output(
            ["git", "rev-parse", f"{revision}:{FIXTURES}"], cwd=REPO, text=True
        ).strip()
        report = {
            "sourceRevision": revision,
            "fixtureTree": tree,
            "macOS": platform.mac_ver()[0],
            "sdk": sdk,
            "rustc": compiler.splitlines()[0],
            "cargo": cargo.splitlines()[0],
            "target": "aarch64-apple-darwin",
            "linkerDriver": version("cc", "--version").splitlines()[0],
            "archives": {n: {"version": v, "sha256": d} for n, (v, d) in archives.items()},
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
