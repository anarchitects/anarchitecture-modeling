"""Build the unpublished Workbench crate and exercise its archive outside the workspace."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import tomllib

output = Path("dist/workbench").resolve()
source = Path("packages/modeling-workbench/rust")
metadata = json.loads(subprocess.check_output(
    ["cargo", "metadata", "--locked", "--no-deps", "--format-version", "1"]
))
packages = {p["name"]: p for p in metadata["packages"]}
name = "anarchitects-modeling-workbench"
crate = packages[name]
version = crate["version"]
stem = f"{name}-{version}"
archive = output / (stem + ".crate")
aliases = {d["rename"]: d["name"] for d in crate["dependencies"]}
assert set(aliases) == {"modeling-core", "modeling-metamodel"}
dependencies = "".join(
    f'{alias} = {{ package = "{package}", version = "={packages[package]["version"]}" }}\n'
    for alias, package in aliases.items()
)

with tempfile.TemporaryDirectory(prefix="workbench-native-") as directory:
    work = Path(directory)
    if sys.argv[1] == "pack":
        # Materialize workspace inheritance and exact public requirements only
        # in scratch. Neither Cargo publication nor an Nx Release map is enabled.
        assert crate["publish"] == []
        shutil.copytree(source / "src", work / "src")
        for file in ("LICENSE", "NOTICE", source / "README.md"):
            shutil.copy(file, work)
        (work / "Cargo.toml").write_text(f"""[package]
name = "{name}"
version = "{version}"
edition = "{crate['edition']}"
license = "{crate['license']}"
description = "Headless modeling authoring and projection"
repository = "https://github.com/anarchitects/anarchitecture-modeling"
publish = false

[dependencies]
{dependencies}""")
        subprocess.run(["cargo", "package"], cwd=work, check=True)
        shutil.copyfile(work / "target/package" / archive.name, archive)
    elif sys.argv[1] == "compare":
        with tarfile.open(archive) as packed:
            packed.extractall(work, filter="data")
        manifest = tomllib.loads((work / stem / "Cargo.toml").read_text())
        assert manifest["package"]["publish"] is False
        assert manifest["dependencies"] == tomllib.loads(dependencies)
        # Reuse only the JSON comparison driver. The independent consumer
        # resolves all semantic dependencies from the archive and crates.io.
        shutil.copyfile("tools/workbench/compare.rs", work / "main.rs")
        portable = Path("bindings/portable")
        for part in ("core", "metamodel", "workbench"):
            shutil.copytree(portable / part, work / "portable" / part)
        shutil.copy(portable / "equality.rs", work / "portable")
        shutil.copy("Cargo.lock", work)
        serde = tomllib.loads(Path("Cargo.toml").read_text())["workspace"]["dependencies"]["serde_json"]
        (work / "Cargo.toml").write_text(f"""[package]
name = "workbench-consumer"
version = "0.0.0"
edition = "2024"
publish = false

[[bin]]
name = "compare"
path = "main.rs"

[dependencies]
modeling-workbench = {{ package = "{name}", path = "{stem}", version = "={version}" }}
serde_json = {{ version = "{serde['version']}", features = {json.dumps(serde['features'])} }}
{dependencies}""")
        subprocess.run(["cargo", "run", "--quiet", "--offline"], cwd=work, check=True)
    else:
        raise ValueError("Expected pack or compare")
