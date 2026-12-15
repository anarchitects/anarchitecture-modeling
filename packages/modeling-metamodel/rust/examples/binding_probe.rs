// A process fixture for the Nx dependency graph. Its output identifies the crate.
use modeling_metamodel as _;

fn main() {
    println!("{}", env!("CARGO_PKG_NAME"));
}
