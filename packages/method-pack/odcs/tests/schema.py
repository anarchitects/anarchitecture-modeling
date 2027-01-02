"""Check the synthetic interchange document against a separately supplied schema."""

import hashlib
import json
import sys
from copy import deepcopy
from pathlib import Path

from jsonschema import Draft201909Validator

SHA256 = "edb41f33ec46e84780e99872ab2bd67f074959d2bf3e9c9fc54e61f8982b0d93"


def check(schema_path):
    raw = schema_path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise ValueError("Expected the pinned ODCS v3.2.0 schema")
    schema = json.loads(raw)
    Draft201909Validator.check_schema(schema)
    validator = Draft201909Validator(schema)
    contract = json.loads(Path(__file__).with_name("order-lines.odcs.json").read_bytes())
    validator.validate(contract)

    def property_by_id(document, identifier):
        return next(p for p in document["schema"][0]["properties"] if p["id"] == identifier)

    numeric_key = deepcopy(contract)
    property_by_id(numeric_key, "line-key")["logicalType"] = "number"
    validator.validate(numeric_key)

    text_weight = deepcopy(contract)
    property_by_id(text_weight, "weight")["logicalType"] = "string"
    validator.validate(text_weight)

    # These are mandatory only in the bounded Modeling profile.
    sparse = deepcopy(contract)
    weight = property_by_id(sparse, "weight")
    del weight["physicalType"], weight["required"]
    validator.validate(sparse)

    revised = deepcopy(contract)
    revised["version"] = "1.1.0"
    revised["slaProperties"][0]["value"] = 1
    validator.validate(revised)

    # The official schema permits other units. Our model deliberately requires hours.
    minutes = deepcopy(contract)
    minutes["slaProperties"][0].update(value=120, unit="min")
    validator.validate(minutes)

    for path, replacement, keyword in [
        (["kind"], "DataProduct", "enum"),
        (["schema", 0, "properties", 1, "logicalType"], "VARCHAR", "enum"),
        (["slaProperties", 0, "value"], None, "required"),
    ]:
        invalid = deepcopy(contract)
        target = invalid
        for key in path[:-1]:
            target = target[key]
        if replacement is None:
            del target[path[-1]]
            expected = path[:-1]
        else:
            target[path[-1]] = replacement
            expected = path
        errors = list(validator.iter_errors(invalid))
        if not any(list(e.path) == expected and e.validator == keyword for e in errors):
            raise ValueError(f"Expected {keyword} failure at {expected}, got {errors}")
        print(f"Rejected {path} ({keyword})")
    print("ODCS v3.2.0: 6 valid, 3 invalid as expected")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
