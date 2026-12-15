"""Compare the #183 archive inventories, packed examples and hosted rollback receipts to #174."""
import argparse
import hashlib
import json
from pathlib import Path
import tarfile


BASE = "1b9f73e8457433f59de07d1ff7fb335388105341"
# Accepted archive digests recorded in the capability-first migration map.
BASE_NPM = {
    "modeling-core": "80ddc0ff936489dad33888291e4e9375352beb85ca5f81536a4acffe483915db",
    "modeling-metamodel": "6eaadebe2fca7953e5ed57356a5b7751706baacb3a839f42d6f82a0e3dba59a3",
}
BASE_CARGO = {
    "modeling-core": "8465a015473423da4fefd532d45acad343849e0c3bd3f83f22f089eab86245db",
    "modeling-metamodel": "f299cbe5560b1823a066a15bf6f05fa15ba33e0da6a980cce898b0a5d0b7d4bf",
}


def read(path):
    return json.loads(path.read_bytes())


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def same(actual, expected, label):
    if actual != expected:
        raise ValueError(f"{label} differs")


def members(path, digest, prefix):
    same(sha256(path), digest, str(path))
    files = {}
    with tarfile.open(path) as archive:
        for member in archive:
            if member.isdir():
                continue
            if not member.isfile() or not member.name.startswith(prefix):
                raise ValueError(f"Unexpected member {member.name} in {path}")
            name = member.name[len(prefix) :]
            if name in files:
                raise ValueError(f"Duplicate member {name} in {path}")
            files[name] = archive.extractfile(member).read()
    return files


def compare_members(before, after, expected_changes, label):
    same(sorted(after), sorted(before), label + " inventory")
    changed = sorted(name for name in after if before[name] != after[name])
    same(changed, sorted(expected_changes), label + " changed files: " + ", ".join(changed))
    print(f"{label}: {len(after)} members; changed {', '.join(changed)}")


def compare_archives(out, current_pair, baseline_pair, baseline_registry, pin):
    for name, ids in pin["packages"].items():
        npm_file = Path(name) / f"anarchitects-{name}-0.0.4.tgz"
        old = members(baseline_pair / npm_file, BASE_NPM[name], "package/")
        new = members(current_pair / npm_file, ids["npm"], "package/")
        outputs = {
            "wasm/backend_bg.wasm": ids["payloads"]["wasm"],
            **{
                f"native/{name}-{lane}.node": sha
                for lane, sha in ids["payloads"].items()
                if lane != "wasm"
            },
        }
        for path, digest in outputs.items():
            same(hashlib.sha256(new[path]).hexdigest(), digest, path)
        compare_members(
            old,
            new,
            [*outputs, "README.md", "package.json", "THIRD-PARTY-NOTICES.txt"],
            name + " npm",
        )
        for path in ("README.md", "package.json"):
            same(
                new[path],
                old[path].replace(BASE.encode(), pin["source"].encode()),
                name + "/" + path,
            )

        stem = f"{name}-{ids['cargoVersion']}"
        crate = stem + ".crate"
        old = members(baseline_registry / crate, BASE_CARGO[name], stem + "/")
        new = members(out / "cargo/registry" / crate, ids["cargo"], stem + "/")
        changes = ["README.md"]
        if name == "modeling-metamodel":
            changes.extend(["Cargo.lock", "Cargo.toml.orig"])
        compare_members(old, new, changes, name + " Cargo")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("output", "baseline_pair", "baseline_registry", "baseline_linux_receipt"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    out = args.output
    pin = read(out / "candidate.json")
    same(set(pin["packages"]), set(BASE_NPM), "candidate pair")
    producer = out / "producer"
    current_pair = producer / "npm-binding-candidates"
    compare_archives(out, current_pair, args.baseline_pair, args.baseline_registry, pin)

    same(
        sha256(args.baseline_linux_receipt),
        "d8b2ba9f9652488b644316393dbb0dd736c11eb20d59aa426db689e22cff60cd",
        "#174 Ubuntu receipt",
    )
    baseline = read(args.baseline_linux_receipt)["publicExamples"]
    same(baseline["source"], BASE, "example baseline revision")
    same(
        baseline["archives"],
        {"@anarchitects/" + n: v for n, v in BASE_NPM.items()},
        "example baseline archives",
    )
    archives = {"@anarchitects/" + n: v["npm"] for n, v in pin["packages"].items()}
    rollback = read(out / "rollback.json")
    same(rollback["source"], pin["source"], "combined rollback source")
    receipts = {
        "native": sha256(out / "native.json"),
        "cargo-staging": sha256(out / "cargo/evidence.json"),
    }
    example_entries = {}
    for lane in ("darwin-arm64", "linux-x64-gnu", "linux-x64-musl"):
        if lane == "darwin-arm64":
            receipt_path = out / (lane + ".json")
            entries = ["root", "native", "safari"]
        else:
            directory = producer / ("npm-binding-receipt-" + lane)
            receipt_path = directory / (lane + ".json")
            hosted_path = directory / (lane + "-rollback.json")
            hosted = read(hosted_path)
            rows = [r for r in rollback["results"] if r["producer"] == lane]
            same(len(rows), 5, lane + " rollback count")
            same(hosted, {**rollback, "results": rows}, lane + " hosted rollback")
            receipts[lane + "-rollback"] = sha256(hosted_path)
            entries = ["root", "native"]
        receipts[lane] = sha256(receipt_path)
        examples = read(receipt_path)["publicExamples"]
        same(examples["source"], pin["source"], lane + " source")
        same(examples["archives"], archives, lane + " archive identities")
        same(sorted(examples["results"]), sorted(entries), lane + " entries")
        for entry in entries:
            reference = baseline["results"]["root" if entry == "root" else "native"]
            same(examples["results"][entry], reference, lane + "/" + entry + " examples")
        example_entries[lane] = entries
        print(lane, "matched #174 examples and both checkpoint orders")

    ledger = read(out / "ledger.json")
    same(ledger["source"], pin["source"], "ledger source")
    same(ledger["rollback"], rollback, "ledger rollback")
    same(ledger["pending"], [], "pending lanes")
    for name in BASE_NPM:
        receipts[name + "-assembly"] = sha256(current_pair / name / "assembly.json")
    result = {
        **ledger,
        "producerRun": pin["run"],
        "receiptSha256": receipts,
        "publicExamples": {
            "referenceSource": BASE,
            "entries": example_entries,
            "referenceResults": baseline["results"],
        },
    }
    (out / "verification.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
