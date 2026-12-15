"""Rehearse release and recovery in memory with a reviewed binding candidate."""
import argparse
from dataclasses import dataclass, replace
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import tarfile
import tomllib

ROOT = Path(__file__).resolve().parents[2]
PROOFS = ROOT / "docs/proofs"
CAPABILITIES = ("modeling-core", "modeling-metamodel")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return sha256(data).hexdigest()


@dataclass(frozen=True)
class Artifact:
    coordinate: str
    source: str
    checksum: str
    data: bytes
    requires: tuple[str, ...]


def candidate(entry, file, source, dependencies):
    data = file.read_bytes()
    require(entry["source"] == source, "candidate source mismatch")
    require(digest(data) == entry["archive"], "retained archive digest mismatch")
    coordinate = f'{entry["package"]}@{entry["version"]}'
    return Artifact(coordinate, source, entry["archive"], data, dependencies)


def member(archive, path):
    return archive.extractfile(path).read()


def legal_files(archive, prefix, manifest):
    require(manifest["license"] == "Apache-2.0", "package license mismatch")
    for name in ("LICENSE", "NOTICE"):
        require(
            member(archive, f"{prefix}/{name}") == (ROOT / name).read_bytes(),
            f"packed {name} mismatch",
        )


def reviewed_archives(pair, registry, ledger, producer):
    lanes = ledger["lanes"]
    source = ledger["source"]
    crates = {}
    packages = {}
    rust_licenses = json.loads(
        (ROOT / "tools/binding-candidates/inputs.json").read_bytes()
    )["rustLibraryLicenses"]
    for name in CAPABILITIES:
        entry = next(p for p in lanes["rust"]["packages"] if p["package"] == name)
        stem = f'{name}-{entry["version"]}'
        depends = tuple(c.coordinate for c in crates.values())
        crate = candidate(entry, registry / f"{stem}.crate", source, depends)
        with tarfile.open(fileobj=BytesIO(crate.data)) as archive:
            manifest = tomllib.loads(member(archive, f"{stem}/Cargo.toml").decode())
            package = manifest["package"]
            require(
                (package["name"], package["version"], package["publish"])
                == (name, entry["version"], ["candidate"]),
                "unexpected Cargo identity or registry",
            )
            legal_files(archive, stem, package)
            if depends:
                core = crates["modeling-core"]
                core_version = core.coordinate.split("@")[1]
                dep = manifest["dependencies"]["modeling-core"]
                require(
                    dep["version"] == "=" + core_version,
                    "Cargo core requirement mismatch",
                )
                lock = tomllib.loads(member(archive, f"{stem}/Cargo.lock").decode())
                locked = next(
                    p for p in lock["package"] if p["name"] == "modeling-core"
                )
                require(
                    (locked["version"], locked["checksum"])
                    == (core_version, core.checksum),
                    "Cargo core lock mismatch",
                )
        crates[name] = crate

        npm_name = "@anarchitects/" + name
        entries = [
            next(p for p in lanes[lane]["packages"] if p["package"] == npm_name)
            for lane in ("darwin-arm64", "linux-x64-gnu", "linux-x64-musl", "safari")
        ]
        receipt_bytes = (pair / name / "assembly.json").read_bytes()
        if "producerRun" in ledger:
            require(
                digest(receipt_bytes) == ledger["receiptSha256"][name + "-assembly"],
                "assembly receipt digest mismatch",
            )
        receipt = json.loads(receipt_bytes)
        identity = entries[0]
        require(
            receipt["source"] == source
            and receipt["nativeRun"] == producer
            and receipt["assembly"] == "ci"
            and receipt["artifact"]["sha256"] == identity["archive"],
            "unexpected npm producer",
        )
        file = f'anarchitects-{name}-{identity["version"]}.tgz'
        deps = (crate.coordinate, *(p.coordinate for p in packages.values()))
        npm = candidate(identity, pair / name / file, source, deps)
        with tarfile.open(fileobj=BytesIO(npm.data)) as archive:
            manifest = json.loads(member(archive, "package/package.json"))
            require(
                (manifest["name"], manifest["version"])
                == (npm_name, identity["version"]),
                "npm manifest identity mismatch",
            )
            legal_files(archive, "package", manifest)
            require(
                member(archive, "package/THIRD-PARTY-NOTICES.txt").strip(),
                "missing binding notices",
            )
            for path, checksum in rust_licenses.items():
                require(
                    digest(member(archive, "package/docs/rust/" + path)) == checksum,
                    "Rust library notice mismatch",
                )
            if packages:
                core = packages["modeling-core"]
                require(
                    manifest["dependencies"]["@anarchitects/modeling-core"]
                    == core.coordinate.rsplit("@", 1)[1],
                    "npm core requirement mismatch",
                )
            for e in entries:
                target = e["target"]
                path = (
                    "wasm/backend_bg.wasm"
                    if e["entry"] == "./wasm"
                    else f"native/{name}-{target}.node"
                )
                require(
                    e["archive"] == npm.checksum
                    and e["source"] == source
                    and digest(member(archive, "package/" + path)) == e["payload"],
                    f"{name} {target} payload mismatch",
                )
        packages[name] = npm
    return [*crates.values(), *packages.values()]


def resume(artifacts, observed, selected):
    """The simulated controller inspects all existing coordinates before accepting a write."""
    for a in artifacts:
        require(digest(a.data) == a.checksum, "retained archive digest mismatch")
        if a.coordinate in observed:
            source, data = observed[a.coordinate]
            require(digest(data) == a.checksum, "immutable version conflict")
            require(source == a.source, "observed provenance mismatch")
            require(
                all(key in observed for key in a.requires),
                "existing package has a missing prerequisite",
            )
    missing = [a.coordinate for a in artifacts if a.coordinate not in observed]
    require(selected == missing, "invalid recovery selection")
    available = set(observed)
    for a in artifacts:
        if a.coordinate in missing:
            require(
                all(key in available for key in a.requires), "unverified prerequisite"
            )
            available.add(a.coordinate)
    for a in artifacts:
        if a.coordinate in missing:
            observed[a.coordinate] = (a.source, a.data)
    return list(selected)


def rejects(reason, artifacts, observed, selected):
    before = observed.copy()
    try:
        resume(artifacts, observed, selected)
    except ValueError as exc:
        require(
            str(exc) == reason and observed == before,
            f"unexpected recovery result: {exc}",
        )
        return
    raise AssertionError(f"expected {reason}")


def rehearse(artifacts):
    order = [a.coordinate for a in artifacts]

    # Interrupt after either registry's core is visible. Re-read state and explicitly
    # select the remaining reviewed coordinates, preserving every observed byte.
    class InterruptedRegistry(dict):
        def __init__(self, last_visible):
            super().__init__()
            self.last_visible = last_visible

        def __setitem__(self, key, value):
            require(key not in self, "duplicate write")
            super().__setitem__(key, value)
            if key == self.last_visible:
                raise InterruptedError("lost response after registry accepted bytes")

    for boundary in (1, 3):
        observed = InterruptedRegistry(order[boundary - 1])
        try:
            resume(artifacts, observed, order)
        except InterruptedError:
            require(list(observed) == order[:boundary], "unexpected interruption point")
        else:
            raise AssertionError("expected interrupted publication")
        rejects("invalid recovery selection", artifacts, observed, order)
        prior = observed.copy()
        require(
            resume(artifacts, observed, order[boundary:]) == order[boundary:],
            "retry mismatch",
        )
        require(
            all(observed[k] == v for k, v in prior.items()), "prior history changed"
        )
        require(
            list(observed) == order and resume(artifacts, observed, []) == [],
            "duplicate write",
        )
    first = artifacts[0]
    rejects("invalid recovery selection", artifacts, {}, [order[1]])
    dependent = artifacts[1]
    rejects(
        "existing package has a missing prerequisite",
        artifacts,
        {dependent.coordinate: (dependent.source, dependent.data)},
        [order[0], *order[2:]],
    )
    swapped = [artifacts[1], artifacts[0], *artifacts[2:]]
    rejects("unverified prerequisite", swapped, {}, [a.coordinate for a in swapped])
    rejects(
        "retained archive digest mismatch",
        [*artifacts[:-1], replace(artifacts[-1], data=b"changed")],
        {},
        order,
    )
    rejects(
        "immutable version conflict",
        artifacts,
        {first.coordinate: (first.source, b"other")},
        order[1:],
    )
    rejects(
        "observed provenance mismatch",
        artifacts,
        {first.coordinate: ("other", first.data)},
        order[1:],
    )
    return order


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("npm_pair", type=Path)
    parser.add_argument("cargo_registry", type=Path)
    parser.add_argument(
        "--post-move", action="store_true", help="select the #183 candidate (default: #167)"
    )
    args = parser.parse_args()
    filename = (
        "post-move-candidate-ledger.json" if args.post_move else "corrected-binding-parity-ledger.json"
    )
    ledger = json.loads((PROOFS / filename).read_bytes())
    run = ledger["producerRun"] if args.post_move else 49167298882
    producer = f"https://github.com/anarchitects/anarchitecture-modeling/actions/runs/{run}"
    artifacts = reviewed_archives(args.npm_pair, args.cargo_registry, ledger, producer)
    order = rehearse(artifacts)
    # The published reference pair already occupies these npm coordinates.
    for a in artifacts[2:]:
        public_hash = ledger["references"]["registry"][a.coordinate.rsplit("@", 1)[0]]
        require(
            public_hash != a.checksum, "expected the historical npm version collision"
        )
    print(
        json.dumps(
            {
                "source": ledger["source"],
                "producer": producer,
                "simulatedOrder": order,
                "verifiedArchives": {a.coordinate: a.checksum for a in artifacts},
                "partialRecoveryAfter": [order[0], order[2]],
                "completeRetryWrites": 0,
            },
            indent=2,
        )
    )
