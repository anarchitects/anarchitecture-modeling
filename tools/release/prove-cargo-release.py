"""Rehearse release source changes, rejection and packaging in disposable Git history."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import shutil
import sys
import tempfile

BASELINE = "e23a0e6f6dcd95adeca4ab644bb53b238228bce5"
ROOT = Path(__file__).resolve().parents[2]
CORE = "modeling-core-rust"
META = "modeling-metamodel-rust"


def rehearse(temp, evidence):
    work = temp / "workspace"
    subprocess.run(
        ["git", "clone", "--quiet", "--no-tags", "--no-hardlinks", str(ROOT), str(work)], check=True
    )
    (work / "node_modules").symlink_to(ROOT / "node_modules", target_is_directory=True)

    def run(*args, expected_error=None):
        result = subprocess.run(
            args,
            cwd=work,
            env={
                **os.environ,
                "GIT_AUTHOR_DATE": "2026-12-15T12:00:00Z",
                "GIT_COMMITTER_DATE": "2026-12-15T12:00:00Z",
                "NX_NO_CLOUD": "true",
                "NX_DAEMON": "false",
                "NX_ISOLATE_PLUGINS": "false",
            },
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        if expected_error is None and result.returncode:
            raise RuntimeError(result.stdout)
        if expected_error and (not result.returncode or expected_error not in result.stdout):
            raise AssertionError(result.stdout)
        return result.stdout.strip()

    run("git", "checkout", "--quiet", "--detach", BASELINE)
    for project in ("modeling-core", "modeling-metamodel"):
        tag = project + "@0.0.4"
        run(
            "git",
            "fetch",
            "--quiet",
            "--no-tags",
            "origin",
            "refs/tags/" + tag + ":refs/tags/" + tag,
        )
    run("git", "remote", "remove", "origin")
    run("git", "config", "user.name", "Release fixture")
    run("git", "config", "user.email", "fixture@example.invalid")
    run("git", "config", "commit.gpgsign", "false")
    run("git", "config", "tag.gpgsign", "false")
    # Use the current entry points against the pinned post-migration history.
    for path in ("tools/cargo/stage-candidates.py", "tools/release/version.mjs"):
        shutil.copyfile(ROOT / path, work / path)
        run("git", "add", path)

    def fixture_readme(name, version):
        # Replay the historical versions even after the real guides move on.
        path = Path("packages") / name / "rust/README.md"
        text = (ROOT / path).read_text()
        for dep in ("modeling-core", "modeling-metamodel"):
            pin = version if dep == name else "0.0.1"
            text = re.sub(rf'^{dep} = "=[^"]+"$', f'{dep} = "={pin}"', text, flags=re.M)
        text = re.sub(rf"https://docs\.rs/{name}/[^/]+/", f"https://docs.rs/{name}/{version}/", text)
        text = re.sub(rf"/{name}-rust@[^/]+/", f"/{name}-rust@{version}/", text)
        (work / path).write_text(text)
        run("git", "add", str(path))

    for name in ("modeling-core", "modeling-metamodel"):
        fixture_readme(name, "0.0.1")
    run("git", "commit", "--allow-empty", "--quiet", "-m", "chore: prepare disposable fixture")
    driver = [sys.executable, str(ROOT / "tools/release/cargo-release.py")]

    def release(label, mode, projects, expected):
        path = temp / (label + ".json")
        before = run("git", "rev-parse", "HEAD"), run("git", "tag")
        run(*driver, "preview", str(path), mode, *projects)
        assert not run("git", "status", "--porcelain")
        receipt = json.loads(path.read_bytes())
        assert sorted(receipt["tags"]) == sorted(expected), (label, receipt)
        if label == "first":
            tampered = temp / "modified-receipt.json"
            tampered.write_text(json.dumps({**receipt, "patch": ""}))
            run(
                *driver,
                "apply",
                str(tampered),
                mode,
                *projects,
                expected_error="Reviewed preview differs"
            )
            assert not run("git", "status", "--porcelain")
        run(*driver, "apply", str(path), mode, *projects)
        assert before == (run("git", "rev-parse", "HEAD"), run("git", "tag"))
        assert not run("git", "diff", "--cached", "--name-only")
        assert bool(run("git", "status", "--porcelain")) == bool(expected)
        if evidence:
            shutil.copyfile(path, evidence / path.name)
        print(label, receipt["tags"], flush=True)
        return receipt

    def change(path, message):
        with (work / path).open("a") as out:
            out.write("\n")
        run("git", "add", path)
        run("git", "commit", "--quiet", "-m", message)

    # Exercise the unchanged npm entry points at the same layout and history.
    npm_names = ["modeling-core", "modeling-metamodel"]
    npm_preview = temp / "npm.json"
    run("node", "tools/release/preview.mjs", "--changelogs", str(npm_preview), "next", *npm_names)
    npm = json.loads(npm_preview.read_bytes())
    assert not run("git", "status", "--porcelain")
    run("node", "tools/release/version.mjs", "next", *npm_names)
    for name in npm_names:
        package = work / "packages" / name
        proposed = npm["projectsVersionData"][name]["newVersion"]
        assert proposed == json.loads((package / "package.json").read_bytes())["version"]
        assert npm["changelogs"][name].strip() in (package / "CHANGELOG.md").read_text()
    print(
        "npm preview and apply",
        {p: d["newVersion"] for p, d in npm["projectsVersionData"].items()},
        flush=True,
    )
    if evidence:
        npm["patch"] = run("git", "diff", "--full-index", "HEAD")
        (evidence / "npm.json").write_text(json.dumps(npm, indent=2) + "\n")
    run("git", "restore", "--worktree", ".")

    first = release("first", "first", [], [CORE + "@0.0.1", META + "@0.0.1"])
    run("git", "add", ".")
    run("git", "commit", "--quiet", "-m", "chore: fixture release baseline")
    prepared_path = temp / "prepared-first.json"
    run(*driver, "preview", str(prepared_path), "prepared-first")
    prepared = json.loads(prepared_path.read_bytes())
    assert prepared["tags"] == first["tags"] and prepared["patch"] == ""
    assert all(v["currentVersion"] == v["newVersion"] == "0.0.1"
               for v in prepared["projectsVersionData"].values())
    run(*driver, "apply", str(prepared_path), "prepared-first", expected_error="preview-only")
    run(sys.executable, "tools/cargo/stage-candidates.py", "--registry", "crates-io",
        "--output", str(temp / "production"))
    assert not run("git", "status", "--porcelain")
    for tag in first["tags"]:
        run("git", "tag", tag)
    baseline = run("git", "rev-parse", "HEAD")
    release("no-op", "next", [], [])
    change(
        "packages/modeling-core/bindings/wasm/src/lib.rs",
        "init(modeling-core-wasm): adjust adapter",
    )
    release("binding-only", "next", [], [])
    change("packages/modeling-core/rust/src/lib.rs", "fix(modeling-core-rust): correct core")
    core = release("core-only", "next", [CORE], [CORE + "@0.0.2", META + "@0.0.2"])
    assert "Updated modeling-core-rust to 0.0.2" in core["patch"]
    run("git", "checkout", "--quiet", "--force", baseline)
    change(
        "packages/modeling-metamodel/rust/src/lib.rs",
        "fix(modeling-metamodel-rust): correct metamodel",
    )
    release("metamodel-only", "next", [META], [META + "@0.0.2"])
    run("git", "add", ".")
    run("git", "commit", "--quiet", "-m", "chore: simulate stale README pins")
    run(sys.executable, "tools/cargo/stage-candidates.py", "--output", str(temp / "stale"),
        expected_error="modeling-metamodel README dependencies")
    assert not (temp / "stale").exists()
    fixture_readme("modeling-metamodel", "0.0.2")
    run("git", "add", ".")
    run("git", "commit", "--quiet", "-m", "chore: prepare disposable archive proof")
    run(sys.executable, "tools/cargo/stage-candidates.py", "--output", str(temp / "cargo"))
    archives = json.loads((temp / "cargo/evidence.json").read_bytes())["packages"]
    assert archives["modeling-core"]["readmeOutput"] == "001 valid=true"
    assert archives["modeling-metamodel"]["readmeOutput"] == "missing-pack at profile.selections.method"
    assert {k: v["version"] for k, v in archives.items()} == {
        "modeling-core": "0.0.1",
        "modeling-metamodel": "0.0.2",
    }
    if evidence:
        shutil.copyfile(temp / "cargo/evidence.json", evidence / "cargo-packages.json")
    print("Independently versioned archives verified twice", flush=True)

    def rejected(label, expected_error):
        path = temp / (label + ".json")
        run(*driver, "preview", str(path), "next", expected_error=expected_error)
        assert not path.exists() and not run("git", "status", "--porcelain")
        if evidence:
            (evidence / (label + ".json")).write_text(
                json.dumps(
                    {
                        "fixtureSource": run("git", "rev-parse", "HEAD"),
                        "observedError": expected_error,
                        "receiptWritten": path.exists(),
                        "worktree": run("git", "status", "--porcelain"),
                    },
                    indent=2,
                )
                + "\n"
            )
        print(label, "rejected before source changes", flush=True)

    run("git", "checkout", "--quiet", baseline)
    misplaced = work / "tools/misplaced-semantic"
    misplaced.mkdir()
    (work / "packages/modeling-core/rust/project.json").rename(misplaced / "project.json")
    run("git", "add", ".")
    run("git", "commit", "--quiet", "-m", "chore: corrupt fixture mapping")
    rejected("invalid-mapping", "Nx/Cargo manifest mapping")
    run("git", "checkout", "--quiet", baseline)
    manifest = work / "tools/conformance/rust/Cargo.toml"
    with manifest.open("a") as out:
        out.write('missing-fixture-package = "=0.0.1"\n')
    change("packages/modeling-core/rust/src/lib.rs", "fix(modeling-core-rust): correct core")
    run("git", "add", ".")
    run("git", "commit", "--quiet", "-m", "test: break fixture lock resolution")
    rejected("failed-lock", "missing-fixture-package")
    run("git", "restore", "--source", baseline, "--", "tools/conformance/rust/Cargo.toml")
    run("git", "add", "tools/conformance/rust/Cargo.toml")
    run("git", "commit", "--quiet", "-m", "test: restore fixture lock resolution")
    release("retry", "next", [CORE], [CORE + "@0.0.2", META + "@0.0.2"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--evidence", type=Path, help="new directory for verified rehearsal receipts"
    )
    args = parser.parse_args()
    if args.evidence:
        args.evidence.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="cargo-release-proof-") as directory:
        rehearse(Path(directory).resolve(), args.evidence)
