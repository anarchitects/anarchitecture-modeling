// A process fixture for the Nx dependency graph. Its output identifies the crate.
use anarchitects_modeling_metamodel as _;

fn main() {
    println!("{}", env!("CARGO_PKG_NAME"));
}
