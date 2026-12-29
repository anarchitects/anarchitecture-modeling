"""Preview or apply the same Nx-calculated Cargo release diff from a clean checkout."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import tomllib

DRIVER = Path(__file__).with_name("cargo-version.mjs").resolve()
PROJECTS = ("modeling-core-rust", "modeling-metamodel-rust")


def git(cwd, *args, **kwargs):
    return subprocess.check_output(["git", *args], cwd=cwd, text=True, **kwargs)


def clean_source(root):
    if git(root, "status", "--porcelain").strip():
        raise ValueError("Use a clean checkout with the reviewed release tooling")
    return git(root, "rev-parse", "HEAD").strip()


def check_lock(work, manifest, env, *, update):
    lock = (work / manifest).with_name("Cargo.lock")

    def external_entries(contents):
        return [p for p in tomllib.loads(contents)["package"] if "source" in p]

    # The Nx driver may already have refreshed the workspace lock before changelog generation.
    before = external_entries(git(work, "show", f"HEAD:{lock.relative_to(work).as_posix()}"))
    command = [
        "cargo",
        "metadata",
        "--offline",
        "--format-version",
        "1",
        "--manifest-path",
        manifest,
    ]
    if update and manifest != "Cargo.toml":
        subprocess.run(command, cwd=work, env=env, check=True, stdout=subprocess.DEVNULL)
    if external_entries(lock.read_text()) != before:
        raise ValueError(f"Unexpected external dependency update in {lock.name}")
    subprocess.run([*command, "--locked"], cwd=work, env=env, check=True, stdout=subprocess.DEVNULL)


def calculate(root, mode, projects):
    source = clean_source(root)
    if git(root, "rev-parse", "--is-shallow-repository").strip() != "false":
        raise ValueError("Cargo release preparation requires full tag and commit history")
    with tempfile.TemporaryDirectory(prefix="modeling-cargo-release-") as directory:
        temp = Path(directory).resolve()
        work = temp / "workspace"
        git(root, "clone", "--quiet", "--no-checkout", "--no-hardlinks", "--", str(root), str(work))
        git(work, "checkout", "--quiet", "--detach", source)
        (work / "node_modules").symlink_to(root / "node_modules", target_is_directory=True)
        env = {
            key: os.environ[key]
            for key in (
                "PATH",
                "HOME",
                "CARGO_HOME",
                "RUSTUP_HOME",
                "DEVELOPER_DIR",
                "TMPDIR",
                "SYSTEMROOT",
            )
            if key in os.environ
        }
        env.update(
            NX_NO_CLOUD="true",
            NX_DAEMON="false",
            NX_ISOLATE_PLUGINS="false",
            NX_INTERACTIVE="false",
            NX_WORKSPACE_ROOT_PATH=str(work),
            CARGO_NET_OFFLINE="true",
            MODELING_RELEASE_SCRATCH=str(work),
        )
        report = temp / "nx.json"
        pin = tomllib.loads((work / "rust-toolchain.toml").read_text())["toolchain"]["channel"]
        for tool in ("cargo", "rustc"):
            version = subprocess.check_output([tool, "--version"], cwd=work, env=env, text=True)
            if version.split()[1] != pin:
                raise ValueError(f"{tool} must match the workspace pin {pin}")
        subprocess.run(
            ["node", str(DRIVER), str(report), mode, *projects], cwd=work, env=env, check=True
        )
        result = json.loads(report.read_bytes())
        for manifest in ("Cargo.toml", "tools/conformance/rust/Cargo.toml"):
            check_lock(work, manifest, env, update=not mode.startswith("prepared-") and bool(result["tags"]))
        git(work, "add", "--intent-to-add", "--", ".")
        changed = set(git(work, "diff", "--name-only", "HEAD").splitlines())
        expected = set(result["changedManifests"])
        if not expected <= changed or changed - expected - {
            "Cargo.lock",
            "tools/conformance/rust/Cargo.lock",
        }:
            raise ValueError(f"Unexpected Cargo release delta: {sorted(changed)}")
        patch = git(work, "diff", "--no-ext-diff", "--no-color", "--full-index", "HEAD")
        return {"source": source, "mode": mode, "projects": projects, **result, "patch": patch}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("preview", "apply"))
    parser.add_argument("receipt", type=Path)
    parser.add_argument("mode", choices=("first", "next", "prepared-first", "prepared-next"))
    parser.add_argument("projects", nargs="*")
    args = parser.parse_args()
    if args.mode.startswith("prepared-") and args.operation != "preview":
        parser.error("Prepared releases are preview-only")
    root = Path(git(Path.cwd(), "rev-parse", "--show-toplevel").strip()).resolve()
    projects = args.projects or list(PROJECTS)
    if len(set(projects)) != len(projects) or set(projects) - set(PROJECTS):
        parser.error("Select exact semantic Nx project names")
    receipt = args.receipt.resolve()
    if (
        receipt.is_relative_to(root)
        and subprocess.run(["git", "check-ignore", "-q", "--", str(receipt)], cwd=root).returncode
    ):
        parser.error("Keep the receipt outside tracked source, e.g. under tmp/")
    if args.operation == "preview" and args.receipt.exists():
        parser.error("Choose a new preview receipt path")
    reviewed = json.loads(args.receipt.read_bytes()) if args.operation == "apply" else None
    result = calculate(root, args.mode, projects)
    if args.operation == "preview":
        args.receipt.parent.mkdir(parents=True, exist_ok=True)
        with args.receipt.open("x") as output:
            json.dump(result, output, indent=2)
            output.write("\n")
    else:
        if result != reviewed or clean_source(root) != result["source"]:
            raise ValueError("Reviewed preview differs from current selection, source or delta")
        if result["patch"]:
            git(root, "apply", "--whitespace=nowarn", "-", input=result["patch"])
    print(args.operation, result["tags"])


if __name__ == "__main__":
    main()
