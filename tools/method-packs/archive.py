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


def check_default_view(view, presentation, pack):
    # The companion selects fields in an exact, single-pack projection.
    # Do not copy model values, instance IDs or reference targets into it.
    def require(ok, reason="incompatible selector or descriptor shape"):
        if not ok:
            raise ValueError(f"invalid Workbench default view: {reason}")

    def fields(obj, *names):
        require(isinstance(obj, dict) and set(obj) == set(names))

    def text(value):
        return isinstance(value, str) and value.strip()

    def index(rows, key):
        require(isinstance(rows, list))
        by_id = {}
        for row in rows:
            require(isinstance(row, dict) and text(row.get(key)))
            require(row[key] not in by_id)
            by_id[row[key]] = row
        return by_id

    fields(view, "kind", "sections")
    fields(presentation, "contractVersion", "profile", "types")
    pin = {key: pack[key] for key in ("id", "version", "contractVersion")}
    require(
        presentation["profile"]["selections"] == [{"dimension": "method", "pack": pin}]
    )
    definitions = index(pack["types"], "id")
    sections = index(view["sections"], "type")
    require(sections.keys() == definitions.keys(), "expected one section per type")
    require(isinstance(presentation["types"], list))
    described = set()
    for entry in presentation["types"]:
        fields(entry, "target", "label", "meaning")
        target = entry["target"]
        fields(target, "kind", "id", "pack")
        require(text(entry["label"]) and text(entry["meaning"]))
        require(target["pack"] == pin and text(target["id"]))
        require(target["id"] in definitions and target["id"] not in described)
        require(target["kind"] == definitions[target["id"]]["kind"])
        described.add(target["id"])
    require(described == definitions.keys())

    require(view["kind"] in ("document", "topology"))
    document = view["kind"] == "document"
    roles = (
        ("summary", "grid", "detail")
        if document
        else ("component", "input", "output", "detail")
    )
    for key, section in sections.items():
        fields(section, "type", "role", "fields")
        require(section["role"] in roles)
        if section["role"] in ("input", "output"):
            require(definitions[key]["kind"] == "member")
        if section["role"] in ("summary", "component"):
            require(definitions[key]["kind"] == "element")
    used = {s["role"] for s in sections.values()}
    require("summary" in used if document else {"component", "input", "output"} <= used)

    for key, section in sections.items():
        props = index(definitions[key]["properties"], "id")
        columns = index(section["fields"], "property")
        require(columns.keys() == props.keys(), f"expected every field of {key}")
        if section["role"] == "input":
            require(
                sum(f.get("link") == "source" for f in columns.values()) == 1,
                f"expected one source for {key}",
            )
        for name, column in columns.items():
            require(text(column.get("label")))
            value = props[name]["value"]
            if value["kind"] == "scalar":
                fields(column, "property", "label")
                continue
            link = column.get("link")
            extra = ["versionProperty"] if link == "local-version" else []
            fields(column, "property", "label", "link", *extra)
            if link == "dependencies":
                require(section["role"] == "output" and value["kind"] == "list")
                value = value["items"]
            require(value["kind"] == "reference")
            targets = value["target"]["types"]
            require(len(targets) == 1 and targets[0]["pack"] == pin)
            target = targets[0]["id"]
            require(
                target in sections and targets[0]["kind"] == definitions[target]["kind"]
            )
            if link == "source":
                require(
                    section["role"] == "input"
                    and sections[target]["role"] == "output"
                    and props[name]["required"]
                )
            elif link == "dependencies":
                require(sections[target]["role"] == "input")
            elif link == "local-version":
                require(
                    section["role"] == "output" and sections[target]["role"] == "detail"
                )
                version = column["versionProperty"]
                require(
                    any(
                        p["id"] == version
                        and p["required"]
                        and p["value"].get("valueType") == "string"
                        for p in definitions[target]["properties"]
                    )
                )
            else:
                require(link == "navigate")


def check_multiplicity_rules(rules, pack):
    # Check the companion's wire shape and pin at both distribution boundaries.
    # Workbench checks the selectors against the composed, effective types.
    pin = {key: pack[key] for key in ("id", "version", "contractVersion")}
    types = {t["id"]: t for t in pack["types"] if t["kind"] == "relationship"}
    seen = set()
    if not isinstance(rules, list):
        raise ValueError("expected multiplicity rules")
    for rule in rules:
        if (
            not isinstance(rule, dict)
            or type(rule.get("version")) is not int
            or rule["version"] != 1
        ):
            raise ValueError("invalid multiplicity rule version")
        target = rule.get("relationship")
        name = target.get("id") if isinstance(target, dict) else None
        if (
            not isinstance(name, str)
            or name not in types
            or name in seen
            or target != {"pack": pin, "kind": "relationship", "id": name}
        ):
            raise ValueError("expected distinct pinned multiplicity relationships")
        seen.add(name)
        fields = {"version", "relationship", "kind"}
        if rule.get("kind") == "declared":
            fields.update(("sourceProperty", "targetProperty"))
            source = rule.get("sourceProperty")
            target = rule.get("targetProperty")
            strings = [
                p["id"]
                for p in types[name]["properties"]
                if p["value"].get("valueType") == "string"
            ]
            if source == target or source not in strings or target not in strings:
                raise ValueError("invalid endpoint property")
        elif rule.get("kind") == "reference":
            fields.update(("pairs", "keys", "nullableProperty", "uniqueRoles"))
            roles = rule.get("uniqueRoles")
            if (
                not isinstance(roles, list)
                or not roles
                or not all(isinstance(s, str) and s.strip() for s in roles)
                or len(set(roles)) != len(roles)
                or not all(
                    isinstance(rule.get(k), str) and rule[k].strip()
                    for k in ("pairs", "keys", "nullableProperty")
                )
            ):
                raise ValueError("invalid reference multiplicity selectors")
        else:
            raise ValueError("unsupported multiplicity rule")
        if set(rule) != fields:
            raise ValueError("unexpected multiplicity rule fields")


def check_workbench(data, examples, read_example, pack):
    # Format 1 binds occurrences in one example. Format 2 describes a
    # document or topology over projected entities without a saved diagram.
    if not isinstance(data, dict):
        raise ValueError("unexpected workbench.json fields")
    version = data.get("formatVersion")
    if type(version) is not int or version not in (1, 2):
        raise ValueError("unsupported workbench.json format")
    keys = (
        {"example", "notations", "views", "notationBindings"}
        if version == 1
        else {"examples", "defaultView"}
    )
    if "multiplicityRules" in data:
        keys.add("multiplicityRules")
        check_multiplicity_rules(data["multiplicityRules"], pack)
    if version == 1 and "displayHints" in data:
        keys.add("displayHints")
    if set(data) != {"formatVersion", "presentation", *keys}:
        raise ValueError("unexpected workbench.json fields")
    selected = [data["example"]] if version == 1 else data["examples"]
    if (
        not isinstance(selected, list)
        or not selected
        or not all(isinstance(e, str) and e in examples for e in selected)
        or len(set(selected)) != len(selected)
    ):
        raise ValueError("unknown Workbench example")
    presentation = data["presentation"]
    for example in selected:
        snapshot = parse(read_example(example))
        if snapshot["views"] or snapshot["notationBindings"]:
            raise ValueError(
                "the Workbench example must start without views or bindings"
            )
        if (
            not isinstance(presentation, dict)
            or type(presentation.get("contractVersion")) is not int
            or presentation["contractVersion"] != 1
            or presentation.get("profile") != snapshot["profile"]
        ):
            raise ValueError(
                "unsupported Workbench contract or mismatched example profile"
            )
    if version == 2:
        check_default_view(data["defaultView"], presentation, pack)
        return
    if "displayHints" in data:
        subprocess.run(
            ["node", str(Path(__file__).with_name("display-hints.mjs"))],
            input=encode({"overview": data, "pack": pack, "profile": snapshot["profile"]}),
            check=True,
        )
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
        check_workbench(data, manifest["examples"], snapshots.get, pack)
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
            check_workbench(
                data, examples, archive.read, parse(archive.read("pack.json"))
            )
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
