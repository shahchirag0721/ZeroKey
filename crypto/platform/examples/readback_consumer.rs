#[path = "../tests/fixtures/readback.rs"]
mod fixture;

fn main() {
    let checks = fixture::exercise();
    println!("ZeroKey SDK v1 native readback consumer: {checks} checks passed");
}
