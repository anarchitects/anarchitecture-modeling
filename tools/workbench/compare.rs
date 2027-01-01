// Test-only line protocol. Links the native Rust crates without the JS ABI.
include!("portable/workbench/mod.rs");

fn main() -> std::io::Result<()> {
    for line in std::io::stdin().lines() {
        println!("{}", dispatch(&line?));
    }
    Ok(())
}
