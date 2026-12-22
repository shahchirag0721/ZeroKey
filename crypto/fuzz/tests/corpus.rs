use std::{fs, path::Path};
use zerokey_crypto_core::readback_wire::{ReadbackPhase, check_readback_frame};
use zerokey_parser_fuzz::{check_organization, check_readback, check_recovery_kit};

fn replay(target: &str, count: usize, check: fn(&[u8])) {
    let mut paths: Vec<_> = fs::read_dir(Path::new("seeds").join(target))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    paths.sort();
    assert_eq!(paths.len(), count);
    for path in paths {
        eprintln!("{}", path.display());
        check(&fs::read(path).unwrap());
    }
}

#[test]
fn recovery_kit_framing() {
    replay("recovery_kit_framing", 8, check_recovery_kit);
}

#[test]
fn personal_vault_readback() {
    let valid = include_bytes!("../seeds/personal_vault_readback/valid-legacy");
    check_readback_frame(valid, ReadbackPhase::CheckMetadata).unwrap();
    replay("personal_vault_readback", 7, check_readback);
}

#[test]
fn organization_wire() {
    replay("organization_wire", 13, check_organization);
}
