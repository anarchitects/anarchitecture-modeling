"""Pack twice from the same Git commit, verify both local registries, and retain one."""
import argparse
import difflib
import errno
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import tarfile
import tempfile
import tomllib

ROOT = Path(__file__).resolve().parents[2]
ORIGINAL = ("modeling-core", "modeling-metamodel")
BRANDED = tuple("anarchitects-" + name for name in ORIGINAL)
INDEX = "file:///modeling-candidate-index"
CRATES_IO_INDEX = "https://github.com/rust-lang/crates.io-index"
REPOSITORY = "https://github.com/anarchitects/anarchitecture-modeling"
# Only revisions through the original handoff can reproduce the old README stubs.
LEGACY_BASE = "6ee2fc57f90860162492f72c697939b663375409"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def same(label, actual, expected):
    if actual != expected:
        raise ValueError(f"{label}: expected {expected!r}, got {actual!r}")


def compare_output(expected, actual):
    # Check each directory before reading any files. An accidentally selected
    # output directory may contain unrelated data or symlinks.
    same(
        f"{actual} entries",
        sorted(p.name for p in actual.iterdir()),
        sorted(p.name for p in expected.iterdir()),
    )
    for entry in expected.iterdir():
        other = actual / entry.name
        if other.is_symlink() or entry.is_dir() != other.is_dir():
            raise ValueError(f"Unexpected output member: {other}")
        if entry.is_dir():
            compare_output(entry, other)
        else:
            if not other.is_file():
                raise ValueError(f"Expected regular file: {other}")
            same(str(other), digest(other.read_bytes()), digest(entry.read_bytes()))


def run(*args, cwd, env=None):
    return subprocess.check_output(args, cwd=cwd, env=env, text=True).strip()


def semantic_pair(versions):
    names = tuple(sorted(versions))
    if names not in (ORIGINAL, BRANDED):
        raise ValueError(f"Unexpected semantic crate pair: {names}")
    return names


def index_path(name):
    return Path("index", name[:2], name[2:4], name)


def stage_manifests(source, revision, versions, roots, destination, *, historical=False):
    core, meta = semantic_pair(versions)
    # Historical revisions declare the local path on metamodel itself.
    dependency = tomllib.loads((roots[meta] / "Cargo.toml").read_text())["dependencies"][core]
    if destination == "crates-io":
        if core in BRANDED and "0.0.0" in versions.values():
            raise ValueError("Prepare both branded versions before production staging")
        for name, directory in roots.items():
            package = tomllib.loads((directory / "Cargo.toml").read_text())["package"]
            same(name + " explicit source version", package.get("version"), versions[name])
        same("committed production requirement", dependency.get("version"), "=" + versions[core])
    pin_root = source if dependency.get("workspace") is True else roots[meta]
    core_path = os.path.relpath(roots[core], pin_root)
    changes = []
    for name, directory in [(None, source), (core, roots[core]), (meta, roots[meta])]:
        manifest = directory / "Cargo.toml"
        path = manifest.relative_to(source).as_posix()
        original = manifest.read_text()
        if name is None:
            old, new = "publish = false", f'publish = ["{destination}"]'
        else:
            description = {
                core: "Core modeling identities, values and structural validation.",
                meta: "Modeling profiles, semantic validation and document operations.",
            }[name]
            old = "[package]\n"
            new = (
                f'{old}description = "{description}"\nrepository = "{REPOSITORY}"\n'
                'readme = "README.md"\nautotests = false\nautoexamples = false\ninclude = ["/src/**/*.rs", "/LICENSE", "/NOTICE", "/README.md"]\n'
            )
            for filename in ("LICENSE", "NOTICE"):
                shutil.copyfile(source / filename, directory / filename)
            readme = directory / "README.md"
            if historical:
                attribution = "Built from" if destination == "crates-io" else "Unpublished Cargo candidate from"
                readme.write_text(
                    f"# {name}\n\n{description}\n\n{attribution} "
                    f"[Modeling Foundation]({REPOSITORY}/tree/{revision}/{directory.relative_to(source).as_posix()}). "
                    "See LICENSE and NOTICE.\n"
                )
            else:
                readme_example(name, versions, readme.read_text())
        same(f"{path} staging anchor count", original.count(old), 1)
        staged = original.replace(old, new)
        if directory == pin_root and destination == "candidate":
            old = f'{core} = {{ path = "{core_path}" }}'
            if "version" in dependency:
                same("source core requirement", dependency["version"], "=" + versions[core])
                old = f'{core} = {{ path = "{core_path}", version = "={versions[core]}" }}'
            same("local core requirement count", staged.count(old), 1)
            staged = staged.replace(
                old,
                f'{core} = {{ path = "{core_path}", version = "={versions[core]}", registry = "candidate" }}',
            )
        manifest.write_text(staged)
        changes.extend(
            difflib.unified_diff(
                original.splitlines(True),
                staged.splitlines(True),
                fromfile="source/" + path,
                tofile="staged/" + path,
            )
        )
    return "".join(changes)


def readme_example(name, versions, text):
    core, meta = semantic_pair(versions)
    same(name + " README heading", text.partition("\n")[0], "# " + name)

    def block(language):
        blocks = re.findall(r"^```" + language + r"\n(.*?)^```", text, re.M | re.S)
        same(name + " README " + language + " example count", len(blocks), 1)
        return blocks[0].strip()

    dependencies = tomllib.loads(block("toml"))
    names = [core] if name == core else [core, meta]
    same(name + " README dependencies", dependencies,
         {"dependencies": {dep: "=" + versions[dep] for dep in names}})
    if name in BRANDED and versions[name] == "0.0.0":
        same(name + " preview warning", "**Unpublished preview.**" in text, True)
        return dependencies["dependencies"], block("rust"), block("text")
    if name in BRANDED:
        same(name + " release instructions", "**Unpublished preview.**" in text, False)
    same(name + " versioned API link",
         f"https://docs.rs/{name}/{versions[name]}/{name.replace('-', '_')}/" in text, True)
    capability = name.removeprefix("anarchitects-")
    notes = "CHANGELOG.anarchitects.md" if name in BRANDED else "CHANGELOG.md"
    changelog = f"{REPOSITORY}/blob/{name}-rust@{versions[name]}/packages/{capability}/rust/{notes}"
    same(name + " release notes link", f"]({changelog})" in text, True)
    return dependencies["dependencies"], block("rust"), block("text")


def verify_example(app, registry, name, versions, hashes, destination, env):
    # Read the example back from the checked archive. The only substitution
    # is the local registry used for unpublished candidate resolution.
    stem = f"{name}-{versions[name]}"
    with tarfile.open(registry / (stem + ".crate")) as archive:
        text = archive.extractfile(stem + "/README.md").read().decode()
    deps, code, expected = readme_example(name, versions, text)
    (app / "src").mkdir(parents=True)
    (app / ".cargo").mkdir()
    config = ["[source.crates-io]"]
    if destination == "candidate":
        config = ['[registries.candidate]', f'index = "{INDEX}"',
                  '[source.candidate]', f'registry = "{INDEX}"']
    config.extend(['replace-with = "packed"', '[source.packed]',
                   'local-registry = ' + json.dumps(str(registry))])
    (app / ".cargo/config.toml").write_text("\n".join(config) + "\n")
    manifest = ['[package]', 'name = "quickstart"', 'version = "0.0.0"',
                'edition = "2024"', '[dependencies]']
    for dep, pin in deps.items():
        spec = f'"{pin}"'
        if destination == "candidate":
            spec = f'{{ version = "{pin}", registry = "candidate" }}'
        manifest.append(f"{dep} = {spec}")
    (app / "Cargo.toml").write_text("\n".join(manifest) + "\n")
    (app / "src/main.rs").write_text(code + "\n")
    isolated = {**env, "CARGO_HOME": str(app / "home")}
    run("cargo", "generate-lockfile", "--offline", cwd=app, env=isolated)
    lock = (app / "Cargo.lock").read_bytes()
    resolved = tomllib.loads(lock.decode())["package"]
    same(name + " README dependency closure",
         sorted((p["name"], p["version"], p["checksum"]) for p in resolved if "source" in p),
         sorted((dep, versions[dep], hashes[dep]["sha256"]) for dep in deps))
    output = run("cargo", "run", "--quiet", "--frozen", cwd=app, env=isolated)
    same(name + " README output", output, expected)
    same(name + " README lock", (app / "Cargo.lock").read_bytes(), lock)
    return output


def verify_archive(name, crate, registry, versions, core_digest, destination):
    core, meta = semantic_pair(versions)
    stem = f"{name}-{versions[name]}"
    packed = registry / (stem + ".crate")
    checksum = digest(packed.read_bytes())
    # Check every source member against the clean export; Cargo generates only
    # the normalized manifest and lock, and renames the staged manifest to .orig.
    expected = {
        p.relative_to(crate).as_posix(): p.read_bytes() for p in (crate / "src").rglob("*.rs")
    }
    for filename in ("LICENSE", "NOTICE", "README.md"):
        expected[filename] = (crate / filename).read_bytes()
    expected["Cargo.toml.orig"] = (crate / "Cargo.toml").read_bytes()
    with tarfile.open(packed, "r:gz") as archive:
        members = archive.getmembers()
        same(
            stem + " members",
            sorted(m.name for m in members),
            sorted(f"{stem}/{key}" for key in [*expected, "Cargo.toml", "Cargo.lock"]),
        )
        if any(not m.isfile() for m in members):
            raise ValueError(f"{stem} contains a non-file member")
        contents = {m.name.removeprefix(stem + "/"): archive.extractfile(m).read() for m in members}
    for path, data in expected.items():
        same(f"{stem}/{path}", digest(contents[path]), digest(data))
    manifest = tomllib.loads(contents["Cargo.toml"].decode())
    package = manifest["package"]
    for field, value in {
        "name": name,
        "version": versions[name],
        "publish": [destination],
        "license": "Apache-2.0",
        "readme": "README.md",
        "repository": REPOSITORY,
    }.items():
        same(f"{stem} {field}", package[field], value)
    deps = {core: {"version": "=" + versions[core]}} if name == meta else {}
    if name == meta and destination == "candidate":
        deps[core]["registry-index"] = INDEX
    same(stem + " normalized dependencies", manifest.get("dependencies", {}), deps)
    lock = tomllib.loads(contents["Cargo.lock"].decode())
    locked = [{"name": name, "version": versions[name]}]
    if name == meta:
        locked[0]["dependencies"] = [core]
        locked.insert(
            0,
            {
                "name": core,
                "version": versions[core],
                "source": "registry+" + (CRATES_IO_INDEX if destination == "crates-io" else INDEX),
                "checksum": core_digest,
            },
        )
    same(stem + " archived lock", lock["package"], locked)
    entry = json.loads((registry / index_path(name)).read_bytes())
    same(
        stem + " index identity",
        (entry["name"], entry["vers"], entry["cksum"]),
        (name, versions[name], checksum),
    )
    same(
        stem + " index requirements",
        [(d["name"], d["req"], d["registry"]) for d in entry["deps"]],
        [(core, "=" + versions[core], CRATES_IO_INDEX if destination == "crates-io" else None)]
        if name == meta else [],
    )
    return {
        "version": versions[name],
        "sha256": checksum,
        "members": {path: digest(data) for path, data in sorted(contents.items())},
    }


def build(work, revision, epoch, rust_bin, evidence, destination):
    source = work / "source"
    source.mkdir(parents=True)
    product_manifest = tomllib.loads(run("git", "show", revision + ":Cargo.toml", cwd=ROOT))
    inputs = [
        "Cargo.toml",
        "Cargo.lock",
        "rust-toolchain.toml",
        ".cargo",
        "LICENSE",
        "NOTICE",
        *product_manifest["workspace"]["members"],
    ]
    with tempfile.TemporaryFile() as output:
        subprocess.run(["git", "archive", revision, *inputs], cwd=ROOT, stdout=output, check=True)
        output.seek(0)
        with tarfile.open(fileobj=output) as archive:
            archive.extractall(source, filter="data")
    env = {
        "HOME": str(work),
        "CARGO_HOME": str(work / "cargo-home"),
        "PATH": os.pathsep.join([str(rust_bin), "/usr/bin", "/bin"]),
        "CARGO_NET_OFFLINE": "true",
        "CARGO_REGISTRIES_CANDIDATE_INDEX": INDEX,
        "SOURCE_DATE_EPOCH": epoch,
    }
    if platform.system() == "Darwin" and "DEVELOPER_DIR" in os.environ:
        env["DEVELOPER_DIR"] = os.environ["DEVELOPER_DIR"]
    # Frozen resolution needs the crates.io index for the product lock. Keep
    # Cargo's temporary candidate registry and all staged writes inside this run.
    registry = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo")) / "registry"
    staging_index = Path(env["CARGO_HOME"]) / "registry/index"
    staging_index.mkdir(parents=True)
    for index in (registry / "index").glob("index.crates.io-*"):
        (staging_index / index.name).symlink_to(index.resolve(), target_is_directory=True)
    pin = tomllib.loads((source / "rust-toolchain.toml").read_text())["toolchain"]["channel"]
    tools = {name: run(name, "-vV", cwd=source, env=env) for name in ("cargo", "rustc")}
    for name, info in tools.items():
        if f"release: {pin}" not in info.splitlines():
            raise ValueError(f"{name} must match {pin}")
    tools["cc"] = run("cc", "--version", cwd=source, env=env)
    tools["hostOS"] = platform.platform()
    if platform.system() == "Darwin":
        tools["macosSDK"] = run("xcrun", "--show-sdk-version", cwd=source, env=env)
    metadata = json.loads(
        run("cargo", "metadata", "--no-deps", "--frozen", "--format-version", "1", cwd=source, env=env)
    )
    members = [p for p in metadata["packages"] if p["id"] in metadata["workspace_default_members"]]
    versions = {p["name"]: p["version"] for p in members}
    core, meta = semantic_pair(versions)
    roots = {p["name"]: Path(p["manifest_path"]).parent for p in members}
    lock = (source / "Cargo.lock").read_bytes()
    historical = not any((root / "README.md").exists() for root in roots.values()) and (
        subprocess.run(["git", "merge-base", "--is-ancestor", revision, LEGACY_BASE],
                       cwd=ROOT, stderr=subprocess.DEVNULL).returncode == 0
    )
    patch = stage_manifests(source, revision, versions, roots, destination, historical=historical)
    run(
        "cargo",
        "package",
        "--package", core, "--package", meta,
        "--registry",
        destination,
        "--frozen",
        cwd=source,
        env=env,
    )
    same("workspace lock after packaging", (source / "Cargo.lock").read_bytes(), lock)

    package_dir = source / "target/package"
    registry = package_dir / "tmp-registry"
    packages = {}
    for name in (core, meta):
        info = verify_archive(
            name, roots[name], registry, versions, packages.get(core, {}).get("sha256"), destination
        )
        same(
            name + " exported Cargo archive",
            digest((package_dir / f"{name}-{versions[name]}.crate").read_bytes()),
            info["sha256"],
        )
        packages[name] = info
        if not historical:
            info["readmeOutput"] = verify_example(
                work / "consumers" / name, registry, name, versions, packages, destination, env
            )
    # Cargo also keeps an advisory .cargo-lock here. Retain only registry data.
    files = {f.relative_to(registry).as_posix() for f in registry.rglob("*") if f.is_file()}
    files.discard(".cargo-lock")
    same(
        "registry inventory",
        sorted(files),
        sorted(
            [f"{n}-{v}.crate" for n, v in versions.items()] + [index_path(n).as_posix() for n in versions]
        ),
    )
    shutil.copytree(registry, evidence / "registry", ignore=shutil.ignore_patterns(".cargo-lock"))
    (evidence / "Cargo.lock").write_bytes(lock)
    (evidence / "staging.patch").write_text(patch)
    report = {
        "sourceRevision": revision,
        "sourceDateEpoch": int(epoch),
        "toolchain": tools,
        "workspaceLockSha256": digest(lock),
        "packagingScriptSha256": digest(Path(__file__).read_bytes()),
        "packages": packages,
    }
    if destination == "crates-io":
        report["registry"] = "https://crates.io"
    (evidence / "evidence.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision", default="HEAD")
    parser.add_argument("--registry", choices=("candidate", "crates-io"), default="candidate",
                        help="registry encoded in the offline archives")
    parser.add_argument(
        "--rust-bin", type=Path, help="directory with real pinned rustc and cargo binaries"
    )
    parser.add_argument(
        "--output", type=Path, help="destination for the verified registry and evidence"
    )
    args = parser.parse_args()
    revision = run(
        "git", "rev-parse", "--verify", "--end-of-options", args.revision + "^{commit}", cwd=ROOT
    )
    epoch = run("git", "show", "-s", "--format=%ct", revision, cwd=ROOT)
    rust_bin = args.rust_bin or Path(run("rustc", "--print", "sysroot", cwd=ROOT)) / "bin"
    rust_bin = rust_bin.resolve(strict=True)
    for name in ("cargo", "rustc"):
        if not (rust_bin / name).is_file() or not os.access(rust_bin / name, os.X_OK):
            parser.error(f"Missing executable {rust_bin / name}")
    directory = "production-crates" if args.registry == "crates-io" else "crate-candidates"
    dest = (args.output or ROOT / "dist" / directory / revision).resolve()
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="modeling-crates-") as temp:
        scratch = Path(temp).resolve()
        if scratch.is_relative_to(ROOT):
            raise ValueError("Select a TMPDIR outside the checkout")
        # Rename only after both runs verify, so a failed run cannot expose a partial pair.
        with tempfile.TemporaryDirectory(dir=dest.parent) as staging:
            first = Path(staging) / "verified"
            second = scratch / "repeat"
            for label, evidence in [("first", first), ("second", second)]:
                build(scratch / label, revision, epoch, rust_bin, evidence, args.registry)
            compare_output(first, second)
            try:
                first.rename(dest)
            except OSError as error:
                if error.errno not in (errno.ENOTEMPTY, errno.EEXIST) or not dest.is_dir():
                    raise
                compare_output(first, dest)
    print(f"Verified two identical builds. Candidate registry and evidence: {dest}")


if __name__ == "__main__":
    main()
