"""Separate ODPS interchange and ODCS identity checks on verified local files."""

import hashlib
import json
import sys
from io import BytesIO
from copy import deepcopy
from pathlib import Path
from zipfile import ZipFile

from jsonschema import Draft201909Validator


def checked(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"Unexpected digest for {path.name}")
    return data


def check(schema_path, odcs_path):
    schema = json.loads(checked(
        schema_path, "b7eae1af15b3c6b18e5dffaa2119212acb38ec73286933c76d16c8712e0d90d1"
    ))
    Draft201909Validator.check_schema(schema)
    validator = Draft201909Validator(schema)
    product = json.loads(Path(__file__).with_name("dispatch.odps.json").read_bytes())
    validator.validate(product)

    # The specification text calls for an output. The schema alone accepts none.
    no_output = deepcopy(product)
    del no_output["outputPorts"]
    validator.validate(no_output)
    bad = deepcopy(product)
    del bad["outputPorts"][0]["inputContracts"][0]["version"]
    errors = list(validator.iter_errors(bad))
    if not any(e.validator == "required" and list(e.path) ==
               ["outputPorts", 0, "inputContracts", 0] for e in errors):
        raise ValueError("Expected the missing dependency version to be rejected")

    data = checked(odcs_path, "22aaa84a1ecd6fc8b4ba8d496ad9a334cef07483dab0d988c0f1193f9961666b")
    with ZipFile(BytesIO(data)) as archive:
        source = json.loads(archive.read("examples/order-lines.json"))
    eligible = {
        (item["id"], item["properties"]["odcs:version"]["value"])
        for item in source["model"]["elements"]
        if item["type"] == "odcs:contract"
        and item["properties"]["odcs:api-version"]["value"] == "v3.2.0"
    }
    port = product["inputPorts"][0]
    dependency = product["outputPorts"][0]["inputContracts"][0]
    key = (port["contractId"], port["version"])
    if key != (dependency["id"], dependency["version"]) or key not in eligible:
        raise ValueError("Expected the same ODCS contract on both references")

    # A consistent but unknown version still satisfies the official ODPS schema.
    for missing_id, missing_version in [("absent", key[1]), (key[0], "9.0.0")]:
        port.update(contractId=missing_id, version=missing_version)
        dependency.update(id=missing_id, version=missing_version)
        validator.validate(product)
        if (missing_id, missing_version) in eligible:
            raise ValueError("Unexpected external contract match")
    print("ODPS v1.1.0 schema and ODCS input identity checks passed")


if __name__ == "__main__":
    check(Path(sys.argv[1]), Path(sys.argv[2]))
