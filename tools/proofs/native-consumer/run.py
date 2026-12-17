"""Build two outside consumers and measure strict decoding on the #112 macOS target."""
import argparse
import json
import os
from pathlib import Path
import platform
import statistics
import subprocess
import tempfile
import time
import tomllib

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
CORE = "modeling-core"
META = "modeling-metamodel"


def workspace_at(revision):
    manifest = subprocess.check_output(["git", "show", revision + ":Cargo.toml"], cwd=REPO)
    return tomllib.loads(manifest.decode())["workspace"]


def semantic_roots(workspace):
    # Before the bindings joined, the workspace contained just the two semantic crates.
    if "dependencies" not in workspace:
        return {Path(member).name: member for member in workspace["members"]}
    return {name: workspace["dependencies"][name]["path"] for name in (CORE, META)}


def semantic_names(workspace):
    deps = workspace.get("dependencies", {})
    names = {key: deps.get(key, {}).get("package", key) for key in (CORE, META)}
    if list(names.values()) not in ([CORE, META], ["anarchitects-" + key for key in (CORE, META)]):
        raise ValueError(f"Unexpected semantic package mapping: {names}")
    return names


def export_source(work, revision, roots):
    paths = ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml", *roots.values(),
             "fixtures/conformance/v1/inputs.json"]
    source = work / "source"
    source.mkdir()
    with tempfile.TemporaryFile() as archive:
        subprocess.run(["git", "archive", revision, "--", *paths], cwd=REPO,
                       stdout=archive, check=True)
        archive.seek(0)
        subprocess.run(["tar", "-xf", "-"], cwd=source, stdin=archive, check=True)
    return source


def consumer(work, name, deps, source, roots, names):
    directory = work / name
    (directory / "src").mkdir(parents=True)
    manifest = f'[package]\nname = "{name}"\nversion = "0.0.0"\nedition = "2024"\n[dependencies]\n'
    for dep in deps:
        manifest += f'{dep} = {{ package = "{names[dep]}", path = "../source/{roots[dep]}" }}\n'
    (directory / "Cargo.toml").write_text(manifest)
    (directory / "src/main.rs").write_text(source)
    return directory


def build(directory, env, expected):
    def cargo(*args, capture=False):
        result = subprocess.run(["cargo", *args], cwd=directory, env=env, check=True,
                                stdout=subprocess.PIPE if capture else None, text=True)
        return result.stdout

    cargo("generate-lockfile", "--offline")
    metadata = json.loads(cargo("metadata", "--frozen", "--format-version", "1", capture=True))
    names = {p["id"]: p["name"] for p in metadata["packages"]}
    edges = {names[n["id"]]: sorted(names[d] for d in n["dependencies"])
             for n in metadata["resolve"]["nodes"]}
    if edges != expected:
        raise ValueError(f"Unexpected dependency closure: {edges}")
    print(f"{directory.name} closure: {edges}", flush=True)
    cargo("build", "--release", "--frozen")
    binary = directory / "target/release" / directory.name
    subprocess.run([binary], cwd=directory, env=env, check=True)
    return binary


def measure(binary, env):
    # wait4 returns the individual child's peak RSS in bytes on Darwin.
    for mode, iterations in [("valid", 1000), ("rejected", 1000), ("at-limit", 25)]:
        elapsed, rss = [], []
        for sample in range(1, 6):
            start = time.perf_counter()
            pid = os.posix_spawn(str(binary), [str(binary), mode, str(iterations)], env)
            _, status, usage = os.wait4(pid, 0)
            if os.waitstatus_to_exitcode(status) != 0:
                raise RuntimeError(f"{mode} process failed: {status}")
            elapsed.append((time.perf_counter() - start) * 1000)
            rss.append(usage.ru_maxrss)
            print(f"{mode} {sample}: {iterations} decodes, {elapsed[-1]:.3f} ms, "
                  f"{rss[-1]} bytes peak RSS")
        print(f"{mode} median batch {statistics.median(elapsed):.3f} ms, "
              f"median peak RSS {statistics.median(rss):.0f} bytes")


def native_tools(work, rust_bin):
    tools = work / "bin"
    tools.mkdir()
    for name in ["cargo", "rustc"]:
        (tools / name).symlink_to((rust_bin / name).resolve(strict=True))
    for name in ["cc", "ld", "ar", "xcrun", "dsymutil"]:
        (tools / name).symlink_to(Path("/usr/bin") / name)
    return tools


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rust-bin", type=Path, required=True,
                        help="Directory containing the pinned native cargo and rustc")
    parser.add_argument("--revision", default="HEAD", help="Foundation source revision to export")
    args = parser.parse_args()
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        parser.error("this resource proof targets Apple Silicon macOS")
    revision = subprocess.check_output(
        ["git", "rev-parse", "--verify", f"{args.revision}^{{commit}}"], cwd=REPO, text=True
    ).strip()
    print(f"Foundation {revision}, macOS {platform.mac_ver()[0]} {platform.machine()}", flush=True)
    with tempfile.TemporaryDirectory(prefix="modeling-native-") as temp:
        work = Path(temp).resolve()
        workspace = workspace_at(revision)
        roots = semantic_roots(workspace)
        names = semantic_names(workspace)
        core_name, meta_name = names[CORE], names[META]
        source = export_source(work, revision, roots)
        tools = native_tools(work, args.rust_bin)
        # PATH contains only the two Rust tools and the native linker utilities.
        env = {"HOME": str(work), "CARGO_HOME": str(work / "cargo-home"),
               "PATH": str(tools), "CARGO_NET_OFFLINE": "true"}
        pin = next(line.split('"')[1] for line in (source / "rust-toolchain.toml").read_text().splitlines()
                   if line.startswith("channel ="))
        for name in ["rustc", "cargo"]:
            version = subprocess.check_output([name, "-vV"], env=env, cwd=work, text=True)
            print(version.strip(), flush=True)
            if f"release: {pin}" not in version.splitlines():
                raise RuntimeError(f"{name} must match {pin}")
        core = consumer(work, "core-only", [CORE], (HERE / "core.rs").read_text(), roots, names)
        build(core, env, {"core-only": [core_name], core_name: []})
        app = consumer(work, "native-proof", [CORE, META], (HERE / "main.rs").read_text(), roots, names)
        data = dict(json.loads((source / "fixtures/conformance/v1/inputs.json").read_text()))
        (app / "empty.json").write_bytes(bytes.fromhex(data["emptyEnvelopeHex"]))
        binary = build(app, env, {"native-proof": [core_name, meta_name], meta_name: [core_name], core_name: []})
        original = Path.cwd()
        try:
            os.chdir(app)
            measure(binary, env)
        finally:
            os.chdir(original)


if __name__ == "__main__":
    main()
