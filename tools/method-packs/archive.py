"""Build the portable Method Pack first. An optional npm stage wraps its exact files."""

import argparse
import json
import re
import subprocess
from pathlib import Path
from zipfile import ZipFile, ZipInfo

WORKSPACE = Path(__file__).resolve().parents[2]
SLUG = r"[a-z0-9]+(?:-[a-z0-9]+)*"


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key {key}")
        result[key] = value
    return result


def read(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"expected regular file {path}")
    return path.read_bytes()


def parse(data):
    def invalid(value):
        raise ValueError(f"invalid JSON number {value}")

    return json.loads(
        data.decode("utf-8"), object_pairs_hook=unique, parse_constant=invalid
    )


def encode(value):
    return (json.dumps(value, indent=2, allow_nan=False) + "\n").encode()


def coordinate(root):
    # Nx Release owns the artifact version. No package manager runs here.
    package = parse(read(root / "package.json"))
    name = "method-pack-" + root.name
    version = package["version"]
    if not re.fullmatch(SLUG, root.name) or package["name"] != "@anarchitects/" + name:
        raise ValueError("project directory and release identity disagree")
    if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?", version):
        raise ValueError("invalid artifact version")
    if package.get("private") is not True or package["license"] != "Apache-2.0":
        raise ValueError(
            "review distribution and license before changing the archive policy"
        )
    return {"id": name, "version": version}


def definition_bytes(root):
    candidates = [root / name for name in ("pack.json", "pack.yaml", "pack.yml")]
    sources = [p for p in candidates if p.exists() or p.is_symlink()]
    if len(sources) != 1:
        raise ValueError("expected exactly one of pack.json, pack.yaml or pack.yml")
    source = sources[0]
    return read(source) if source.suffix == ".json" else compile_yaml(source)


def compile_yaml(path):
    return subprocess.run(
        ["node", str(Path(__file__).with_name("yaml.mjs"))],
        input=read(path),
        stdout=subprocess.PIPE,
        check=True,
    ).stdout


def check_coverage(data, pin):
    def text(value):
        return isinstance(value, str) and value.strip()

    fields = {"formatVersion", "pack", "scope", "limitations"}
    if not isinstance(data, dict) or set(data) - {"standard"} != fields:
        raise ValueError("unexpected coverage.json fields")
    if type(data["formatVersion"]) is not int or data["formatVersion"] != 1:
        raise ValueError("unsupported coverage.json format")
    if data["pack"] != pin:
        raise ValueError("coverage.json must match the exact pack pin")
    limits = data["limitations"]
    if (
        not text(data["scope"])
        or not isinstance(limits, list)
        or not limits
        or not all(text(limit) for limit in limits)
    ):
        raise ValueError("expected a scope and non-empty limitations")
    if "standard" in data:
        standard = data["standard"]
        if (
            not isinstance(standard, dict)
            or set(standard) != {"name", "version"}
            or not all(text(value) for value in standard.values())
        ):
            raise ValueError("expected a standard name and version")


def check_workbench(data, examples, read_example):
    # Format 1 manifests are closed. Keep optional Workbench data in a
    # conventional file, bound to one example with an exact profile.
    if not isinstance(data, dict) or set(data) != {
        "formatVersion",
        "example",
        "presentation",
        "notations",
        "views",
        "notationBindings",
    }:
        raise ValueError("unexpected workbench.json fields")
    if type(data["formatVersion"]) is not int or data["formatVersion"] != 1:
        raise ValueError("unsupported workbench.json format")
    example = data["example"]
    if not isinstance(example, str) or example not in examples:
        raise ValueError("unknown Workbench example")
    snapshot = parse(read_example(example))
    if snapshot["views"] or snapshot["notationBindings"]:
        raise ValueError("the Workbench example must start without views or bindings")
    presentation = data["presentation"]
    if (
        not isinstance(presentation, dict)
        or type(presentation.get("contractVersion")) is not int
        or presentation["contractVersion"] != 1
        or presentation.get("profile") != snapshot["profile"]
    ):
        raise ValueError("unsupported Workbench contract or mismatched example profile")
    for items in (
        presentation.get("types"),
        data["notations"],
        data["views"],
        data["notationBindings"],
    ):
        if not isinstance(items, list) or not items:
            raise ValueError("expected a labeled and bound Workbench example")


def build(root, artifact, output):
    definition = definition_bytes(root)
    pack = parse(definition)
    pin = {key: pack[key] for key in ("id", "version", "contractVersion")}
    if not all(isinstance(v, str) and v.strip() for v in pin.values()):
        raise ValueError("expected an exact pack pin")
    examples = root / "examples"
    if examples.is_symlink():
        raise ValueError("expected local examples")
    snapshots = {}
    for path in sorted(examples.glob("*.json")):
        if not re.fullmatch(SLUG, path.stem):
            raise ValueError(f"invalid example name {path.name}")
        data = read(path)
        selections = parse(data)["profile"]["selections"]
        if not any(s["pack"] == pin for s in selections):
            raise ValueError(f"{path.name} does not select {pin}")
        snapshots["examples/" + path.name] = data
    # YAML copies demonstrate authoring. Ship each snapshot exactly once.
    for path in sorted([*examples.glob("*.yaml"), *examples.glob("*.yml")]):
        canonical = snapshots.get("examples/" + path.stem + ".json")
        if canonical is None:
            raise ValueError(f"{path.name} requires a matching JSON example")
        # Ignore object key order, preserve array order and distinguish true from 1.
        if json.dumps(parse(compile_yaml(path)), sort_keys=True) != json.dumps(
            parse(canonical), sort_keys=True
        ):
            raise ValueError(f"{path.name} differs from {path.stem}.json")
    if not snapshots:
        raise ValueError("at least one example is required")
    manifest = {
        "format": "modeling-method-pack",
        "formatVersion": 1,
        "artifact": artifact,
        "pack": pin,
        "definition": "pack.json",
        "requires": pack["requires"],
        "conflicts": pack["conflicts"],
        "examples": list(snapshots),
        "license": "Apache-2.0",
    }
    files = {
        "manifest.json": encode(manifest),
        "pack.json": definition,
        **snapshots,
        "README.md": read(root / "README.md"),
        "LICENSE": read(WORKSPACE / "LICENSE"),
        "NOTICE": read(WORKSPACE / "NOTICE"),
    }
    sidecar = root / "workbench.json"
    if sidecar.exists() or sidecar.is_symlink():
        data = parse(read(sidecar))
        check_workbench(data, manifest["examples"], snapshots.get)
        files["workbench.json"] = encode({"artifact": artifact, **data})
    coverage = root / "coverage.json"
    if coverage.exists() or coverage.is_symlink():
        data = parse(read(coverage))
        check_coverage(data, pin)
        files["coverage.json"] = encode({"artifact": artifact, **data})
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w") as archive:
        for name, data in files.items():
            entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)


def stage_npm(path, artifact, output, *, distribution=False):
    with ZipFile(path) as archive:
        manifest = parse(archive.read("manifest.json"))
        examples = manifest["examples"]
        if (
            manifest["artifact"] != artifact
            or not examples
            or examples != sorted(set(examples))
            or not all(re.fullmatch(rf"examples/{SLUG}\.json", e) for e in examples)
        ):
            raise ValueError("unexpected archive identity or examples")
        files = [
            "manifest.json",
            "pack.json",
            *examples,
            "README.md",
            "LICENSE",
            "NOTICE",
        ]
        if "workbench.json" in archive.namelist():
            data = parse(archive.read("workbench.json"))
            if not isinstance(data, dict) or data.pop("artifact", None) != artifact:
                raise ValueError("unexpected Workbench artifact")
            check_workbench(data, examples, archive.read)
            files.append("workbench.json")
        if "coverage.json" in archive.namelist():
            data = parse(archive.read("coverage.json"))
            if not isinstance(data, dict) or data.pop("artifact", None) != artifact:
                raise ValueError("unexpected coverage artifact")
            check_coverage(data, manifest["pack"])
            files.append("coverage.json")
        if archive.namelist() != files:
            raise ValueError("unexpected archive contents")
        for name in files:
            target = output / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.read(name))
    package = {
        "name": "@anarchitects/" + artifact["id"],
        "version": artifact["version"],
        "private": True,
        "license": manifest["license"],
        "files": files,
        "exports": {
            ".": "./pack.json",
            "./manifest": "./manifest.json",
            "./example": "./" + examples[0],
            "./examples/*": "./examples/*.json",
            "./package.json": "./package.json",
        },
    }
    for key in ("workbench", "coverage"):
        filename = key + ".json"
        if filename in files:
            package["exports"]["./" + key] = "./" + filename
        else:
            # A local npm-stage directory can outlive an optional file.
            (output / filename).unlink(missing_ok=True)
    if distribution:
        # Only the disposable distribution directory is public. Local npm-stage
        # and the workspace package must both stay private.
        del package["private"]
        package["repository"] = {
            "type": "git",
            "url": "git+https://github.com/anarchitects/anarchitecture-modeling.git",
            "directory": "packages/method-pack/"
            + artifact["id"].removeprefix("method-pack-"),
        }
        package["publishConfig"] = {
            "access": "public",
            "registry": "https://registry.npmjs.org",
            "provenance": True,
        }
    (output / "package.json").write_bytes(encode(package))
    return package


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["build", "npm"])
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    identity = coordinate(args.root)
    dist = args.root / "dist"
    archive = dist / "portable" / f"{identity['id']}-{identity['version']}.zip"
    if args.action == "build":
        build(args.root, identity, archive)
        print(archive)
    else:
        stage_npm(archive, identity, dist / "npm")
        print(dist / "npm")
