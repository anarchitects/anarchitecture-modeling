//! Independent single-pack consumer. Arguments after the directory come from
//! the host's release selection and rule-independent profile policy.
use anarchitects_modeling_core::ModelProfile;
use anarchitects_modeling_metamodel::{
    MethodPackSource, PROFILE_DIMENSIONS, PackReference, ProfileDefinition, Selection,
    load_method_packs,
};
use std::{env, fs, path::Path};

fn main() {
    let args: Vec<_> = env::args().skip(1).collect();
    let [
        directory,
        artifact_id,
        artifact_version,
        id,
        version,
        contract,
        dimension,
    ] = &args[..]
    else {
        panic!(
            "expected directory, artifact ID and version, pack ID, version, contract and dimension"
        );
    };
    let dir = Path::new(directory);
    let pin = PackReference {
        id: id.clone(),
        version: version.clone(),
        contract_version: contract.clone(),
    };
    let profile = ProfileDefinition {
        identity: ModelProfile {
            id: "consumer".into(),
            version: "1".into(),
        },
        selections: vec![Selection {
            dimension: PROFILE_DIMENSIONS
                .into_iter()
                .find(|d| d.as_str() == dimension)
                .unwrap(),
            pack: pin.clone(),
        }],
    };
    let source = MethodPackSource {
        artifact_id,
        artifact_version,
        pin: &pin,
        manifest: &fs::read(dir.join("manifest.json")).unwrap(),
        definition: &fs::read(dir.join("pack.json")).unwrap(),
    };
    let composed = load_method_packs(&profile, &[source]).expect("load selected pack");
    assert_eq!(composed.packs.len(), 1);
    assert_eq!(composed.packs[0].pin, pin);
    println!(
        "Loaded {id}@{version} with {} types",
        composed.packs[0].types.len()
    );
}
