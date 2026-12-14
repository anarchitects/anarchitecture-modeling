"""Install one of the reviewed package pairs in a new private consumer checkout."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile

REVISION = "bc07f26ab5742a8d93e5d331d1c1b0545ad0bd45"
LOCK = "0cac4de8b531816fac7cb2f8a26e1dd3c1452af8e38bfc1a20a53b9e4204a3d6"
CORE = "modeling-core"
META = "modeling-metamodel"
MANIFESTS = (
    "package.json",
    "apps/archimate-vscode/package.json",
    "packages/archimate/metamodel-3_2/package.json",
)
PROOFS = Path(__file__).resolve().parents[3] / "docs/proofs"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_files(archive, directory):
    with tarfile.open(archive, "r:gz") as packed:
        expected = set()
        for item in packed:
            if item.isdir():
                continue
            path = Path(item.name)
            if not item.isfile() or path.parts[0] != "package" or ".." in path.parts:
                raise ValueError(f"Unexpected member {item.name}")
            relative = path.relative_to("package")
            expected.add(relative)
            if (directory / relative).read_bytes() != packed.extractfile(item).read():
                raise ValueError(
                    f"Installed file differs from {archive.name}: {relative}"
                )
        actual = {p.relative_to(directory) for p in directory.rglob("*") if p.is_file()}
        if actual != expected:
            raise ValueError(
                f"Unexpected installed inventory for {archive.name}: {actual ^ expected}"
            )


def prepare(args):
    workspace = args.destination.resolve()
    workspace.mkdir(mode=0o700, exist_ok=False)
    subprocess.run(
        [
            "git",
            "clone",
            "--local",
            "--no-hardlinks",
            "--quiet",
            str(args.consumer.resolve()),
            str(workspace),
        ],
        check=True,
    )
    subprocess.run(
        ["git", "checkout", "--quiet", "--detach", REVISION], cwd=workspace, check=True
    )
    if sha(workspace / "yarn.lock") != LOCK:
        raise ValueError("Unexpected baseline lockfile")
    baseline = args.lane == "baseline"
    version = "0.0.3" if baseline else "0.0.4"
    ledger = json.loads((PROOFS / "corrected-binding-parity-ledger.json").read_bytes())
    checksums = (
        {
            CORE: "248ffc057b8f80a6be59f7d932ffb58501b27d776cd4c94e985b0f4ef9294d28",
            META: "40e3765fee6aa3fd71c85d97004b3d269128b4d5f8939feb6016ea90eeac7a97",
        }
        if baseline
        else {
            item["package"].split("/")[1]: item["archive"]
            for item in ledger["lanes"]["darwin-arm64"]["packages"]
        }
    )
    archives = {}
    for name in (CORE, META):
        directory = args.archives if baseline else args.archives / name
        archive = directory / f"anarchitects-{name}-{version}.tgz"
        if sha(archive) != checksums[name]:
            raise ValueError(f"Unexpected {name} archive")
        archives[name] = archive
    if not baseline:
        retained = workspace / "reviewed-archives"
        retained.mkdir()
        for archive in archives.values():
            shutil.copyfile(archive, retained / archive.name)
        for relative in MANIFESTS:
            path = workspace / relative
            manifest = json.loads(path.read_bytes())
            for name, archive in archives.items():
                key = "@anarchitects/" + name
                deps = manifest[
                    "devDependencies" if relative == "package.json" else "dependencies"
                ]
                if deps[key] != "0.0.3":
                    raise ValueError(f"Unexpected consumer requirement for {key}")
                deps[key] = version
                if relative == "package.json":
                    manifest.setdefault("resolutions", {})[key] = (
                        "file:./reviewed-archives/" + archive.name
                    )
            path.write_text(json.dumps(manifest, indent=2) + "\n")
    args_install = ["yarn", "install", "--mode=skip-build"]
    if baseline:
        args_install.append("--immutable")
    subprocess.run(
        args_install,
        cwd=workspace,
        env={**os.environ, "YARN_ENABLE_NETWORK": "false"},
        check=True,
    )
    for name, archive in archives.items():
        verify_files(archive, workspace / "node_modules/@anarchitects" / name)
    if args.lane == "native":
        for relative in (
            "apps/archimate-vscode/src",
            "apps/archimate-vscode/test",
            "packages/archimate/metamodel-3_2/src",
        ):
            for path in (workspace / relative).rglob("*"):
                if path.suffix not in (".mjs", ".ts"):
                    continue
                original = text = path.read_text()
                for name in archives:
                    text = text.replace(
                        f"'@anarchitects/{name}'", f"'@anarchitects/{name}/native'"
                    )
                if text != original:
                    path.write_text(text)
    print(
        f"{args.lane}: verified both installed archives; yarn.lock {sha(workspace / 'yarn.lock')}"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("lane", choices=("baseline", "candidate", "native"))
    parser.add_argument("consumer", type=Path)
    parser.add_argument("archives", type=Path)
    parser.add_argument("destination", type=Path)
    prepare(parser.parse_args())
