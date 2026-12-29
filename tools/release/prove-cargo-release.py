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
TRANSITION = "a70329431a61f88ce84b8ea4969ea2f5a3abf0d4"
ROOT = Path(__file__).resolve().parents[2]
CORE = "modeling-core-rust"
META = "modeling-metamodel-rust"


def rehearse(temp, evidence, *, branded=False):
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

    run("git", "checkout", "--quiet", "--detach", TRANSITION if branded else BASELINE)
    tags = ["modeling-core@0.0.4", "modeling-metamodel@0.0.4"]
    if branded:
        tags = [CORE + "@0.0.1", META + "@0.0.1", "modeling-core@0.1.0", "modeling-metamodel@0.1.0"]
    for tag in tags:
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
    def fixture_readme(name, version):
        # The original guides belong to the unprefixed 0.0.1 distribution.
        path = Path("packages") / name / "rust/README.md"
        text = run("git", "show", f"{TRANSITION}:{path}") + "\n"
        for dep in ("modeling-core", "modeling-metamodel"):
            pin = version if dep == name else "0.0.1"
            text = re.sub(rf'^{dep} = "=[^"]+"$', f'{dep} = "={pin}"', text, flags=re.M)
        text = re.sub(rf"https://docs\.rs/{name}/[^/]+/", f"https://docs.rs/{name}/{version}/", text)
        text = re.sub(rf"/{name}-rust@[^/]+/", f"/{name}-rust@{version}/", text)
        (work / path).write_text(text)
        run("git", "add", str(path))

    if not branded:
        for path in (
            "tools/cargo/stage-candidates.py",
            "tools/release/version.mjs",
            "tools/release/selection.mjs",
        ):
            shutil.copyfile(ROOT / path, work / path)
            run("git", "add", path)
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

    if branded:
        return rehearse_transition(work, temp, run, driver, release, change)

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
    # This pre-plugin fixture lets Cargo prune an unused registry entry in
    # the early refresh. The guard must compare with the committed lock.
    with (work / "Cargo.lock").open("a") as out:
        out.write(
            '\n[[package]]\nname = "unused-fixture"\nversion = "1.0.0"\n'
            'source = "registry+https://github.com/rust-lang/crates.io-index"\n'
        )
    run("git", "add", "Cargo.lock")
    change("packages/modeling-metamodel/rust/src/lib.rs", "fix(modeling-metamodel-rust): exercise lock drift")
    rejected("external-lock-drift", "Unexpected external dependency update in Cargo.lock")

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


def rehearse_transition(work, temp, run, driver, release, change):
    """Keep the original release tags reachable while exercising the new namespaces."""
    original = run("git", "show-ref", "--tags").splitlines()
    roots = [work / "packages" / name / "rust" for name in ("modeling-core", "modeling-metamodel")]
    for root in roots:
        name = root.parent.name
        manifest = root / "Cargo.toml"
        text = manifest.read_text().replace(f'name = "{name}"', f'name = "anarchitects-{name}"')
        text = text.replace('version = "0.0.1"', 'version = "0.0.0"')
        text = text.replace('modeling-core = { path', 'anarchitects-modeling-core = { path')
        manifest.write_text(text.replace('version = "=0.0.1"', 'version = "=0.0.0"'))
        for path in (work / "Cargo.toml", work / "tools/conformance/rust/Cargo.toml"):
            path.write_text(path.read_text().replace(
                name + ' = { path', name + ' = { package = "anarchitects-' + name + '", path'
            ))
    for manifest in ("Cargo.toml", "tools/conformance/rust/Cargo.toml"):
        run("cargo", "metadata", "--offline", "--format-version", "1", "--manifest-path", manifest)
    # Exercise frozen discovery on every graph rebuild, including the one
    # between version application and changelog generation. Keep the fixture's
    # explicit targets and use the installed plugin for graph inference only.
    config = json.loads((work / "nx.json").read_bytes())
    config["plugins"].insert(0, {
        "plugin": "@anarchitects/nx-rust",
        "include": ["Cargo.toml", "packages/**/Cargo.toml"],
        "options": {
            "workspaceManifests": ["Cargo.toml"],
            "targetNames": dict.fromkeys(("build", "buildRelease", "test", "check", "lint", "format"), False),
        },
    })
    (work / "nx.json").write_text(json.dumps(config, indent=2) + "\n")
    run("git", "add", ".")
    run("git", "commit", "--quiet", "-m", "chore: simulate the approved crate identities")
    first_tags = ["anarchitects-" + project + "@0.0.1" for project in (CORE, META)]
    first = release("branded-first", "first", [], first_tags)
    for root in roots:
        assert (root / "CHANGELOG.anarchitects.md").read_text().startswith("## 0.0.1")
        assert "rename the core semantic Nx project" not in (root / "CHANGELOG.anarchitects.md").read_text()
    assert [u["name"] for u in first["distributions"]] == [
        "anarchitects-modeling-core", "anarchitects-modeling-metamodel"
    ]
    run("git", "add", ".")
    run("git", "commit", "--quiet", "-m", "chore: simulate prepared branded releases")
    # The retention job starts from a fresh checkout without an ignored tmp/ tree.
    prepared = work / "tmp/cargo-first.json"
    assert not prepared.parent.exists()
    run(*driver, "preview", str(prepared), "prepared-first")
    receipt = json.loads(prepared.read_bytes())
    assert sorted(receipt["tags"]) == sorted(first_tags) and receipt["patch"] == ""
    run(*driver, "preview", str(prepared), "prepared-first", expected_error="Choose a new preview receipt")
    assert json.loads(prepared.read_bytes()) == receipt
    # Same 0.0.1 source versions, but only the unprefixed 0.0.1 tags exist.
    refused = temp / "wrong-history.json"
    run(*driver, "preview", str(refused), "next", expected_error="Missing reachable Cargo tag")
    assert not refused.exists() and run("git", "show-ref", "--tags").splitlines() == original
    for tag in first_tags:
        run("git", "tag", tag)
    run(*driver, "preview", str(refused), "prepared-first", expected_error="Existing Cargo tag")
    assert not refused.exists()
    release("branded-no-op", "next", [], [])
    run(*driver, "preview", str(refused), "prepared-next", expected_error="No Cargo updates")
    def check_prepared(label, expected):
        run("git", "add", ".")
        run("git", "commit", "--quiet", "-m", "chore: prepare Cargo versions")
        path = temp / (label + ".json")
        run(*driver, "preview", str(path), "prepared-next")
        receipt = json.loads(path.read_bytes())
        assert sorted(receipt["tags"]) == sorted(expected["tags"]) and receipt["patch"] == ""
        run(*driver, "apply", str(path), "prepared-next", expected_error="preview-only")

    baseline = run("git", "rev-parse", "HEAD")
    # Exercise both release roots. A shared cache input must not release core.
    config = json.loads((work / "nx.json").read_bytes())
    config["namedInputs"]["methodPackSources"] = ["{projectRoot}/pack.yaml"]
    (work / "nx.json").write_text(json.dumps(config, indent=2) + "\n")
    run("git", "add", "nx.json")
    change("packages/modeling-metamodel/rust/src/lib.rs", "fix(modeling-metamodel-rust): correct profiles")
    meta = release("branded-metamodel", "next", [], ["anarchitects-" + META + "@0.0.2"])
    assert meta["projectsVersionData"][CORE]["newVersion"] is None
    assert '=0.0.1' in (roots[1] / "Cargo.toml").read_text()
    assert not any("modeling-core/rust/" in path for path in meta["changedManifests"])
    check_prepared("prepared-meta", meta)
    run("git", "checkout", "--quiet", "--force", baseline)
    change("packages/modeling-core/rust/src/lib.rs", "fix(modeling-core-rust): correct branded core")
    pair = release("branded-core", "next", [CORE], [
        "anarchitects-" + project + "@0.0.2" for project in (CORE, META)
    ])
    assert 'anarchitects-modeling-core = { path = "../../modeling-core/rust", version = "=0.0.2" }' in (
        roots[1] / "Cargo.toml"
    ).read_text()
    for root in roots:
        assert (root / "CHANGELOG.anarchitects.md").read_text().startswith("## 0.0.2")
        assert not run("git", "diff", TRANSITION, "--", str(root / "CHANGELOG.md"),
                       str(root.parent / "package.json"), str(root.parent / "CHANGELOG.md"))
    check_prepared("prepared-pair", pair)
    assert set(original) <= set(run("git", "show-ref", "--tags").splitlines())
    print("Original Cargo and npm histories preserved", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--evidence", type=Path, help="new directory for verified rehearsal receipts"
    )
    args = parser.parse_args()
    if args.evidence:
        args.evidence.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="cargo-release-proof-") as directory:
        rehearse(Path(directory).resolve() / "branded", args.evidence, branded=True)
        rehearse(Path(directory).resolve(), args.evidence)
