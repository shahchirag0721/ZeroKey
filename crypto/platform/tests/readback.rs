#[path = "fixtures/readback.rs"]
mod fixture;

#[test]
fn native_readback_consumer_and_abi() {
    assert_eq!(fixture::exercise(), 27);
}
