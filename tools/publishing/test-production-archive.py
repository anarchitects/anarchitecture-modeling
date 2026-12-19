"""Exercise the data-only reader with the first independent Cargo/npm versions."""
import base64
import hashlib
from importlib.util import module_from_spec, spec_from_file_location
from io import BytesIO
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = spec_from_file_location("archive_reader", Path(__file__).with_name("inspect-production-archive.py"))
reader = module_from_spec(spec)
spec.loader.exec_module(reader)


def pack(path, prefix, members):
    with tarfile.open(path, "w:gz") as archive:
        for name, value in members.items():
            data = value.encode() if isinstance(value, str) else value
            info = tarfile.TarInfo(f"{prefix}/{name}")
            info.size = len(data)
            archive.addfile(info, BytesIO(data))


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.addCleanup(setattr, reader, "ROOT", reader.ROOT)
        reader.ROOT = self.root
        self.members = {}
        for file in ("LICENSE", "NOTICE"):
            self.members[file] = file.encode()
            (self.root / file).write_bytes(self.members[file])
        self.name = reader.NAMES[1]
        package = self.root / "packages" / self.name
        (package / "rust").mkdir(parents=True)
        (package / "rust/Cargo.toml").write_text('[package]\nversion="0.0.1"\n')
        (package / "package.json").write_text('{"version":"0.0.5"}')

    def test_cargo(self):
        self.check_cargo(reader.NAMES)

    def test_branded_cargo(self):
        self.check_cargo(reader.BRANDED)

    def test_branded_metamodel_only(self):
        self.check_cargo(reader.BRANDED, "0.0.2")

    def check_cargo(self, names, version="0.0.1"):
        dependency, name = names
        entry = {"registry": "https://crates.io", "name": name, "version": version}
        core = {"name": dependency, "version": "0.0.1", "sha256": "a" * 64}
        manifest = f'''[package]
name="{name}"
version="{version}"
description="fixture"
license="Apache-2.0"
readme="README.md"
repository="https://github.com/anarchitects/anarchitecture-modeling"
publish=["crates-io"]
[dependencies.{dependency}]
version="=0.0.1"
'''
        lock = f'''[[package]]
name="{name}"
version="{version}"
dependencies=["{dependency}"]
[[package]]
name="{dependency}"
version="0.0.1"
checksum="{core["sha256"]}"
source="registry+https://github.com/rust-lang/crates.io-index"
'''
        self.members.update({"Cargo.toml": manifest, "Cargo.lock": lock, "README.md": "# Public fixture"})
        root = self.root / "packages" / self.name / "rust"
        (root / "Cargo.toml").write_text(manifest)
        (root / "README.md").write_text(self.members["README.md"])
        path = self.root / "meta.crate"

        def inspect():
            pack(path, name + "-" + version, self.members)
            return reader.inspect(path, entry, core)

        result = inspect()
        self.assertEqual(result["deps"][0]["name"], dependency)
        self.assertEqual(result["deps"][0]["version_req"], "=0.0.1")
        self.assertEqual(result["readme"], "# Public fixture")
        self.members["Cargo.toml"] = manifest.replace('["crates-io"]', '["candidate"]')
        with self.assertRaisesRegex(ValueError, "nonproduction Cargo"):
            inspect()
        self.members["Cargo.toml"] = manifest
        self.members["Cargo.lock"] = lock.replace(core["sha256"], "f" * 64)
        with self.assertRaisesRegex(ValueError, "core resolution"):
            inspect()
        if names == reader.BRANDED:
            self.members["Cargo.lock"] = lock
            self.members["Cargo.toml"] = manifest.replace(dependency, "modeling-core")
            with self.assertRaisesRegex(ValueError, "core dependency"):
                inspect()
            self.members["Cargo.toml"] = manifest
            self.members["README.md"] = "# Changed after review"
            with self.assertRaisesRegex(ValueError, "branded README"):
                inspect()

    def test_npm(self):
        core = {"version": "0.0.5"}
        manifest = {"name": "@anarchitects/" + self.name, "version": "0.0.5", "private": False,
                    "license": "Apache-2.0", "dependencies": {"@anarchitects/modeling-core": "0.0.5", "tslib": "^2.3.0"},
                    "publishConfig": {"registry": reader.REGISTRY, "access": "public", "provenance": True}}
        native = {"types": "./dist/index.d.ts", "import": "./native/index.mjs"}
        wasm = {"types": "./wasm/index.d.ts", "import": "./wasm/index.mjs"}
        manifest.update(main=native["import"], module=native["import"], browser=wasm["import"],
                        exports={"./package.json": "./package.json", ".": {"node": native, "default": wasm},
                                 "./native": native, "./wasm": wasm})
        for route in (native, wasm):
            for entrypoint in route.values():
                self.members[entrypoint[2:]] = "fixture"
        paths = ["wasm/backend_bg.wasm"] + [
            f"native/{self.name}-{p}.node" for p in ("darwin-arm64", "linux-x64-gnu", "linux-x64-musl")
        ]
        for path in paths:
            self.members[path] = path.encode()
        self.members["package.json"] = json.dumps(manifest)
        self.members["THIRD-PARTY-NOTICES.txt"] = "fixture notices"
        path = self.root / "meta.tgz"
        pack(path, "package", self.members)
        entry = {"registry": reader.REGISTRY, "name": manifest["name"], "version": manifest["version"],
                 "payloads": {p: hashlib.sha256(self.members[p]).hexdigest() for p in paths},
                 "integrity": "sha512-" + base64.b64encode(hashlib.sha512(path.read_bytes()).digest()).decode()}
        self.assertEqual(reader.inspect(path, entry, core), manifest)
        entry["payloads"][paths[0]] = "a" * 64
        with self.assertRaisesRegex(ValueError, "binding payload digest"):
            reader.inspect(path, entry, core)
        self.members["dist/index.js"] = "retired runtime"
        pack(path, "package", self.members)
        with self.assertRaisesRegex(ValueError, "expected declarations"):
            reader.inspect(path, entry, core)
        self.members[".npmrc"] = "fixture"
        pack(path, "package", self.members)
        with self.assertRaisesRegex(ValueError, "hidden archive member"):
            reader.inspect(path, entry, core)


if __name__ == "__main__":
    unittest.main()
