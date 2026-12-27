"""Reproduce and verify one Nx-selected portable release without publishing."""

import argparse
import base64
import hashlib
import re
import subprocess
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from archive import WORKSPACE, SLUG, build, coordinate, encode, parse, read, stage_npm


def run(*args, cwd=WORKSPACE):
    return subprocess.check_output(args, cwd=cwd, text=True).strip()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def wrapper(archive, artifact, output, stage):
    package = stage_npm(archive, artifact, stage, distribution=True)
    (report,) = parse(
        run(
            "npm",
            "pack",
            "--offline",
            "--ignore-scripts",
            "--json",
            "--pack-destination",
            output,
            cwd=stage,
        ).encode()
    )
    name = f"anarchitects-{artifact['id']}-{artifact['version']}.tgz"
    path = output / name
    integrity = (
        "sha512-" + base64.b64encode(hashlib.sha512(read(path)).digest()).decode()
    )
    if report["filename"] != name or report["integrity"] != integrity:
        raise ValueError("npm identity or integrity mismatch")
    with tarfile.open(path, "r:gz") as tar, ZipFile(archive) as source:
        expected = {"package/" + n: source.read(n) for n in source.namelist()}
        expected["package/package.json"] = encode(package)
        if sorted(tar.getnames()) != sorted(expected):
            raise ValueError("unexpected npm payload")
        for entry in tar:
            if (
                not entry.isfile()
                or entry.mode & 0o111
                or tar.extractfile(entry).read() != expected[entry.name]
            ):
                raise ValueError(f"npm differs from reviewed data: {entry.name}")
    return {"name": package["name"], "file": name, "integrity": integrity}


def assemble(root, revision, output, npm, nx):
    artifact = coordinate(root)
    output = output.resolve()
    if artifact["version"] == "0.0.0" or nx["newVersion"] != artifact["version"]:
        raise ValueError("version the source before preparing a candidate")
    project = artifact["id"]
    tag = project + "@" + artifact["version"]
    info = parse(read(root / "distribution.json"))
    if (
        set(info) != {"license", "origin", "scope", "notes", "impact"}
        or info["impact"] not in ("none", "patch", "feature", "breaking")
        or info["license"] != "Apache-2.0"
        or not all(isinstance(s, str) and s.strip() for s in info.values())
    ):
        raise ValueError(
            "expected pack-specific license, origin, scope and release notes"
        )
    output.mkdir()
    archive = output / (tag.replace("@", "-") + ".zip")
    build(root, artifact, archive)
    with ZipFile(archive) as source:
        manifest = parse(source.read("manifest.json"))
        if manifest["pack"] != parse(read(root / "tests/consumer.json"))["pack"]:
            raise ValueError("semantic pin differs from consumer policy")
        files = []
        for entry in source.infolist():
            if not entry.file_size or entry.external_attr >> 16 != 0o100644:
                raise ValueError("expected non-empty data files")
            files.append(
                {
                    "path": entry.filename,
                    "size": entry.file_size,
                    "sha256": sha(source.read(entry)),
                }
            )
    with TemporaryDirectory() as temp:
        scratch = Path(temp)
        rebuilt = scratch / archive.name
        build(root, artifact, rebuilt)
        if read(archive) != read(rebuilt):
            raise ValueError("ZIP rebuild mismatch")
        if npm:
            package = wrapper(archive, artifact, output, scratch / "stage")
            wrapper(rebuilt, artifact, scratch, scratch / "repeat")
            if read(output / package["file"]) != read(scratch / package["file"]):
                raise ValueError("npm rebuild mismatch")
    provenance = {
        "source": "https://github.com/anarchitects/anarchitecture-modeling",
        "revision": revision,
        "nx": nx,
        "tag": tag,
        "artifact": artifact,
        "format": manifest["format"],
        "formatVersion": manifest["formatVersion"],
        "pack": manifest["pack"],
        "distribution": info,
        "files": files,
        "builder": "tools/method-packs/release.py",
        "identicalBuilds": 2,
        "zip": {"file": archive.name, "sha256": sha(read(archive))},
    }
    if npm:
        provenance["npm"] = package
    (output / "provenance.json").write_bytes(encode(provenance))
    sums = "".join(f"{sha(read(p))}  {p.name}\n" for p in sorted(output.iterdir()))
    (output / "SHA256SUMS").write_bytes(sums.encode())
    return sha(sums.encode())


def verify(expected, supplied):
    if sorted(p.name for p in expected.iterdir()) != sorted(
        p.name for p in supplied.iterdir()
    ) or any(read(p) != read(supplied / p.name) for p in expected.iterdir()):
        raise ValueError("candidate differs from clean rebuild")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["prepare", "verify"])
    parser.add_argument("mode", choices=["first", "next"])
    parser.add_argument("project")
    parser.add_argument("directory", type=Path)
    parser.add_argument("--npm", action="store_true")
    args = parser.parse_args()
    project = args.project
    if not re.fullmatch("method-pack-" + SLUG, project):
        raise ValueError("expected an exact Method Pack project")
    root = WORKSPACE / "packages/method-pack" / project.removeprefix("method-pack-")
    artifact = coordinate(root)
    revision = run("git", "rev-parse", "HEAD")
    if (
        run("git", "status", "--porcelain")
        or run("git", "rev-parse", "--is-shallow-repository") != "false"
    ):
        raise ValueError("use a clean checkout with complete history and tags")
    tags = run("git", "tag", "--list", project + "@*").splitlines()
    tag = project + "@" + artifact["version"]
    if not read(root / "CHANGELOG.md").startswith(
        ("## " + artifact["version"] + " ").encode()
    ):
        raise ValueError("expected the Nx changelog for this version")
    with TemporaryDirectory() as temp:
        if tag in tags:
            if (
                args.action != "verify"
                or run("git", "rev-parse", tag + "^{commit}") != revision
            ):
                raise ValueError(
                    "already tagged, verify retained bytes at the tagged revision"
                )
            # Reuse the reviewed preview after tagging. The owner record binds
            # this file and the tag history is checked before any attachment.
            nx = parse(read(args.directory / "provenance.json"))["nx"]
        else:
            if (args.mode == "first") != (not tags):
                raise ValueError("release mode disagrees with project tag history")
            preview = Path(temp) / "preview.json"
            run("node", "tools/release/preview.mjs", preview, args.mode, project)
            plan = parse(read(preview))
            if (
                list(plan) != [project]
                or plan[project]["newVersion"] != artifact["version"]
            ):
                raise ValueError(
                    "expected only the selected pack at the prepared Nx version"
                )
            nx = plan[project]
        output = Path(temp) / "rebuilt"
        digest = assemble(root, revision, output, args.npm, nx)
        if args.action == "verify":
            verify(output, args.directory)
        subprocess.run(
            ["node", "tools/method-packs/check.mjs", root, "--candidate", output],
            cwd=WORKSPACE,
            check=True,
        )
        if args.action == "prepare":
            args.directory.mkdir()
            for file in output.iterdir():
                (args.directory / file.name).write_bytes(read(file))
        print(f"{project}@{artifact['version']} {revision} SHA256SUMS sha256:{digest}")


if __name__ == "__main__":
    main()
