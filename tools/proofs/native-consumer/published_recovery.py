"""Replay the accepted fixture harness against the two crates.io dependencies."""
import json
from pathlib import Path
import shutil
import subprocess

from archives import ADAPTER, FIXTURES, check, native_environment, replay, sha
from run import CORE, META, REPO

PARITY = REPO / "tools/binding-parity"


def stage(root, pin):
    # Copy only the test adapter, projection and data. Neither product source
    # directory exists in this application.
    app = root / ADAPTER
    for path in (ADAPTER / "src", Path("bindings/portable"), FIXTURES):
        shutil.copytree(REPO / path, root / path)
    # The current harness uses branded aliases. Replay the exact #209 inputs.
    def original(file):
        return subprocess.check_output(
            ["git", "show", f'{pin["source"]}:{ADAPTER}/{file}'], cwd=REPO, text=True
        )

    manifest = original("Cargo.toml")
    lock = original("Cargo.lock")
    packages = pin["packages"]
    for name in (CORE, META):
        version = packages[name]["cargoVersion"]
        local = f'{name} = {{ path = "../../../packages/{name}/rust" }}'
        check(manifest.count(local), 1, name + " fixture dependency")
        manifest = manifest.replace(local, f'{name} = "={version}"')
        # Preserve every existing fixture-tool version and checksum.
        anchor = f'name = "{name}"\nversion = "{version}"\n'
        check(lock.count(anchor), 1, name + " fixture lock")
        lock = lock.replace(
            anchor,
            anchor
            + 'source = "registry+https://github.com/rust-lang/crates.io-index"\n'
            + f'checksum = "{packages[name]["cargo"]}"\n',
        )
    for binary, source in [("recovery", "recovery.rs"), ("typed", "typed-recovery.rs")]:
        shutil.copyfile(PARITY / source, app / "src" / source)
        manifest += f'\n[[bin]]\nname = "{binary}"\npath = "src/{source}"\n'
    (app / "Cargo.toml").write_text(manifest)
    (app / "Cargo.lock").write_text(lock)
    return app


def verify(work, tools, pin, archives, destination):
    accepted = json.loads((REPO / "docs/proofs/post-move-candidate-ledger.json").read_bytes())
    oracle = (PARITY / "oracle.json").read_bytes()
    check(sha(oracle), accepted["oracleSha256"], "reference observations")
    check(pin["fixtureTree"], accepted["fixtureTree"], "fixture revision")
    root = work / "recovery"
    app = stage(root, pin)
    historical = json.loads((REPO / "docs/proofs/published-209/recovery.json").read_bytes())
    check(
        sha((app / "Cargo.lock").read_bytes()),
        historical["nativeChecks"]["lockSha256"],
        "#209 fixture lock",
    )
    # Add the locked fixture tools to the verified offline consumer's vendor tree.
    vendor = work / "vendor"
    subprocess.run(
        [
            tools / "cargo", "vendor", "--frozen", "--no-delete",
            "--manifest-path", REPO / ADAPTER / "Cargo.toml", vendor,
        ],
        cwd=REPO,
        check=True,
        stdout=subprocess.DEVNULL,
    )
    home = root / "home"
    home.mkdir()
    cargo_home = home / "cargo"
    cargo_home.mkdir()
    (cargo_home / "config.toml").write_text(
        '[source.crates-io]\nreplace-with = "retained"\n'
        f'[source.retained]\ndirectory = {json.dumps(str(vendor))}\n'
    )
    env = {**native_environment(home, tools), "CARGO_HOME": str(cargo_home)}

    def run(*args, data=None):
        return subprocess.check_output(args, cwd=app, env=env, input=data, timeout=180)

    run("cargo", "fetch", "--frozen")
    metadata = json.loads(run("cargo", "metadata", "--frozen", "--format-version", "1"))
    for pkg in metadata["packages"]:
        if pkg["name"] == "modeling-conformance":
            continue
        path = Path(pkg["manifest_path"]).resolve(strict=True)
        check(path.is_relative_to(vendor), True, pkg["name"])
    run("cargo", "build", "--bins", "--frozen")
    binaries = app / "target/debug"
    cases = replay(binaries / "modeling-conformance", app, env, root / FIXTURES)
    baseline = accepted["lanes"]["rust"]
    check(cases["baseline"]["cases"], baseline["cases"], "published native corpus")
    check(cases["negativeControl"]["cases"], baseline["negativeControl"], "negative control")
    ordered = json.loads(run(binaries / "recovery"))
    check(ordered, json.loads(oracle)["envelopes"], "ordered recovery bytes")
    typed = json.loads(run(binaries / "typed", data=json.dumps(ordered).encode()))
    for kind in ("strict", "authoring"):
        value = bytes.fromhex(typed[kind])
        check(json.loads(value), json.loads(bytes.fromhex(ordered[kind])), "typed semantics")
        check(sha(value), accepted["lanes"]["rust-typed"]["envelopes"][kind]["sha256"], kind)
    report = {
        "source": pin["source"],
        "archiveSource": "retained-offline",
        "archives": archives,
        "fixtureTree": pin["fixtureTree"],
        "oracleSha256": sha(oracle),
        "lockSha256": sha((app / "Cargo.lock").read_bytes()),
        "envelopes": ordered,
        "typedEnvelopes": typed,
        **cases,
    }
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("x") as out:
        print(json.dumps(report, indent=2), file=out)
    print("Native fixtures, negative control and recovery passed.", destination)
