"""Read the approved distribution archive as data and derive registry metadata."""
import base64
import hashlib
import json
from pathlib import Path
import sys
import tarfile
import tomllib

ROOT = Path(__file__).resolve().parents[2]
NAMES = ("modeling-core", "modeling-metamodel")
BRANDED = tuple("anarchitects-" + name for name in NAMES)
REGISTRY = "https://registry.npmjs.org"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def inspect(path, entry, core):
    cargo = entry["registry"] == "https://crates.io"
    name = entry["name"].removeprefix("@anarchitects/")
    version = entry["version"]
    branded = cargo and name in BRANDED
    names = BRANDED if branded else NAMES
    workbench = name == ("anarchitects-modeling-workbench" if cargo else "modeling-workbench")
    require((name in names or workbench) and entry["name"] == (name if cargo else "@anarchitects/" + name),
            "unexpected capability")
    prefix = f"{name}-{version}/" if cargo else "package/"
    with tarfile.open(path, "r:gz") as archive:
        files = {}
        for member in archive:
            require(member.isfile() and member.name.startswith(prefix), "unexpected archive member")
            relative = member.name[len(prefix):]
            require(not set(relative.split("/")) & {"", ".", ".."} and "\\" not in relative,
                    "invalid archive path")
            require(not any(part.startswith(".") for part in relative.split("/"))
                    or (cargo and relative == ".cargo_vcs_info.json"), "unexpected hidden archive member")
            require(relative not in files, "duplicate archive member")
            files[relative] = member

        def read(relative):
            return archive.extractfile(files[relative]).read()

        for legal in ("LICENSE", "NOTICE"):
            require(read(legal) == (ROOT / legal).read_bytes(), f"{legal} differs from source")

        if cargo:
            root = ROOT / "packages" / name.removeprefix("anarchitects-") / "rust"
            source = tomllib.loads((root / "Cargo.toml").read_text())
            # The original archive no longer has a matching source manifest on main.
            # Only the exact published bytes can be replayed across this rename.
            if not branded and source["package"].get("name") in BRANDED:
                published = json.loads((ROOT / "tools/proofs/published/pin.json").read_bytes())["packages"][name]
                require(version == published["cargoVersion"]
                        and hashlib.sha256(path.read_bytes()).hexdigest() == published["cargo"],
                        "unexpected historical Cargo archive")
            else:
                require(source["package"]["version"] == version, "version differs from committed Cargo source")
            manifest = tomllib.loads(read("Cargo.toml").decode())
            allowed = {"Cargo.toml", "Cargo.toml.orig", "Cargo.lock", "LICENSE", "NOTICE", "README.md", ".cargo_vcs_info.json"}
            require(all(p in allowed or (p.startswith("src/") and p.endswith(".rs")) for p in files),
                    "unexpected semantic crate file")
            package = manifest["package"]
            require((package["name"], package["version"], package["license"]) ==
                    (name, version, "Apache-2.0"), "crate identity mismatch")
            require(package.get("publish", ["crates-io"]) == ["crates-io"], "nonproduction Cargo registry")
            expected = {} if name == names[0] else {names[0]: {"version": "=" + core["version"]}}
            if workbench:
                expected = {
                    alias: {"package": "anarchitects-" + alias, "version": "=" + pin}
                    for alias, pin in zip(NAMES, ("0.0.2", "0.1.1") if version == "0.0.1" else [
                        tomllib.loads((ROOT / "packages" / dep / "rust/Cargo.toml").read_text())["package"]["version"]
                        for dep in NAMES
                    ])
                }
                if version != "0.0.1":
                    require(entry["dependencies"] == {s["package"]: s["version"][1:] for s in expected.values()},
                            "unexpected Workbench dependency pins")
                require(read("README.md") == (root / "README.md").read_bytes(), "Workbench guide differs")
                sources = {str(f.relative_to(root)) for f in (root / "src").rglob("*.rs")}
                require(sources == set(files) - allowed and
                        all(read(f) == (root / f).read_bytes() for f in sources), "Workbench source differs")
            require(manifest.get("dependencies", {}) == expected, "nonproduction core dependency")
            require(not any(manifest.get(k) for k in ("dev-dependencies", "build-dependencies", "target", "features")),
                    "unexpected Cargo dependency or feature")
            repo = "https://github.com/anarchitects/anarchitecture-modeling"
            require(package["repository"] == repo and package["readme"] == "README.md", "crate metadata mismatch")
            if branded:
                require(source["package"]["name"] == name and core["name"] == names[0],
                        "unexpected branded release")
                require(read("README.md") == (root / "README.md").read_bytes()
                        and b"**Unpublished preview.**" not in read("README.md"), "unexpected branded README")
                require(package["publish"] == ["crates-io"] and package["description"].strip(),
                        "missing branded metadata")
                if expected:
                    require(source["dependencies"][names[0]]["version"] == "=" + core["version"],
                            "unexpected source core pin")
            lock = tomllib.loads(read("Cargo.lock").decode())["package"]
            require(sorted(p["name"] for p in lock) == sorted([name, *(BRANDED if workbench else expected)]), "Cargo.lock package mismatch")
            require(next(p for p in lock if p["name"] == name)["version"] == version, "Cargo.lock version mismatch")
            deps = []
            if workbench:
                for alias, spec in expected.items():
                    pin = next(p for p in lock if p["name"] == spec["package"])
                    require(pin["source"] == "registry+https://github.com/rust-lang/crates.io-index"
                            and "=" + pin["version"] == spec["version"]
                            and pin["checksum"] == core["checksums"][spec["package"]], "Workbench lock mismatch")
                    deps.append(dict(name=spec["package"], explicit_name_in_toml=alias,
                                     version_req=spec["version"], features=[], optional=False,
                                     default_features=True, target=None, kind="normal", registry=None))
            elif expected:
                pin = next(p for p in lock if p["name"] == names[0])
                require((pin["version"], pin["checksum"], pin["source"]) ==
                        (core["version"], core["sha256"], "registry+https://github.com/rust-lang/crates.io-index"),
                        "Cargo.lock core resolution mismatch")
                deps.append(dict(name=names[0], version_req="=" + core["version"], features=[],
                                 optional=False, default_features=True, target=None, kind="normal", registry=None))
            return dict(name=name, vers=version, license="Apache-2.0", description=package["description"],
                        repository=repo, deps=deps, features={}, authors=package.get("authors", []),
                        keywords=package.get("keywords", []), categories=package.get("categories", []),
                        readme_file="README.md", readme=read("README.md").decode(),
                        rust_version=package.get("rust-version"), links=package.get("links"),
                        homepage=package.get("homepage"), documentation=package.get("documentation"),
                        badges={})

        require(json.loads((ROOT / "packages" / name / "package.json").read_bytes())["version"] == version,
                "version differs from committed npm source")
        require(all(p in {"LICENSE", "NOTICE", "README.md", "package.json", "THIRD-PARTY-NOTICES.txt"}
                    or p.startswith(("native/", "wasm/", "dist/", "docs/")) for p in files), "unexpected npm root file")
        manifest = json.loads(read("package.json"))
        require((manifest["name"], manifest["version"], manifest["license"], manifest["private"]) ==
                (entry["name"], version, "Apache-2.0", False), "npm identity mismatch")
        require("scripts" not in manifest and manifest["publishConfig"] ==
                {"registry": REGISTRY, "access": "public", "provenance": True}, "unexpected publish configuration")
        native = {"types": "./dist/index.d.ts", "import": "./native/index.mjs"}
        wasm = {"types": "./wasm/index.d.ts", "import": "./wasm/index.mjs"}
        require(manifest.get("exports") == {"./package.json": "./package.json", ".": {"node": native, "default": wasm},
                                            "./native": native, "./wasm": wasm}
                and manifest.get("main") == manifest.get("module") == native["import"]
                and manifest.get("browser") == wasm["import"], "unexpected Rust-backed npm entries")
        require(all(p.endswith(".d.ts") for p in files if p.startswith("dist/"))
                and all(v[2:] in files for route in (native, wasm) for v in route.values()),
                "expected declarations and Rust-backed entry files")
        deps = {"tslib": "^2.3.0"}
        if name == NAMES[1]:
            deps["@anarchitects/modeling-core"] = core["version"]
        if workbench:
            deps = {
                "@anarchitects/" + dep: json.loads((ROOT / "packages" / dep / "package.json").read_bytes())["version"]
                for dep in NAMES
            }
            root = ROOT / "packages" / name
            require(read("README.md") == (root / "README.md").read_bytes()
                    and read("dist/index.d.ts") == (root / "src/index.d.ts").read_bytes(),
                    "Workbench guide or declarations differ")
        require(manifest["dependencies"] == deps, "unexpected npm dependency")
        paths = {f"native/{name}-{platform}.node" for platform in ("darwin-arm64", "linux-x64-gnu", "linux-x64-musl")}
        if workbench:
            paths.update(f"native/{name}-{platform}.node" for platform in ("darwin-x64", "linux-arm64-gnu"))
        paths.add("wasm/backend_bg.wasm")
        require(set(entry["payloads"]) == paths == {p for p in files if p.endswith((".node", ".wasm"))},
                "unexpected binding payload set")
        for p in paths:
            require(hashlib.sha256(read(p)).hexdigest() == entry["payloads"][p], "binding payload digest mismatch")
        require(read("THIRD-PARTY-NOTICES.txt").strip(), "missing binding notices")
        integrity = "sha512-" + base64.b64encode(hashlib.sha512(path.read_bytes()).digest()).decode()
        require(integrity == entry["integrity"], "npm integrity mismatch")
        return manifest


if __name__ == "__main__":
    entry, core = json.load(sys.stdin)
    print(json.dumps(inspect(Path(sys.argv[1]), entry, core)))
