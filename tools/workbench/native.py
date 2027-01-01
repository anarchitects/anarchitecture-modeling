"""Build the Workbench crate and exercise its archive outside the workspace."""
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
        # in scratch. The workspace manifest must still forbid direct publication.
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
readme = "README.md"

[dependencies]
{dependencies}""")
        subprocess.run(["cargo", "generate-lockfile"], cwd=work, check=True)
        for attempt in range(2):
            subprocess.run(["cargo", "package", "--locked"], cwd=work, check=True)
            candidate = work / "target/package" / archive.name
            if attempt == 0:
                first = candidate.read_bytes()
                candidate.unlink()
            else:
                assert candidate.read_bytes() == first, "Non-reproducible crate"
        print(archive.name)
        shutil.copyfile(work / "target/package" / archive.name, archive)
    elif sys.argv[1] == "compare":
        with tarfile.open(archive) as packed:
            packed.extractall(work, filter="data")
        manifest = tomllib.loads((work / stem / "Cargo.toml").read_text())
        assert "publish" not in manifest["package"]
        assert manifest["package"]["name"] == name
        assert manifest["package"]["version"] == version
        guide = (work / stem / "README.md").read_text()
        assert guide == (source / "README.md").read_text()
        example = work / "example"
        (example / "src").mkdir(parents=True)
        requirements = guide.split("```toml\n")[1].split("```")[0]
        expected = tomllib.loads(dependencies)
        expected["modeling-workbench"] = {"package": name, "version": "=" + version}
        assert tomllib.loads(requirements)["dependencies"] == expected
        (example / "Cargo.toml").write_text(
            '[package]\nname = "quickstart"\nversion = "0.0.0"\nedition = "2024"\n' +
            requirements + f'[patch.crates-io]\n{name} = {{ path = "../{stem}" }}\n'
        )
        (example / "src/main.rs").write_text(guide.split("```rust\n")[1].split("```")[0])
        subprocess.run(["cargo", "run", "--quiet", "--offline"], cwd=example, check=True)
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
