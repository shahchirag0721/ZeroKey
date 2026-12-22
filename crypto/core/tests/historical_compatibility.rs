use zerokey_crypto_core::{
    backup::{BackupReadLimits, BackupV1Metadata},
    credentials::{normalize_account_key, normalize_recovery_key},
    envelope::{PersonalItemEnvelope, WrappedKey},
    organization::{SignatureValue as Value, write_canonical_json},
    policy::ArgonWorkFactors,
};

#[test]
fn shared_credential_and_item_examples() {
    let examples = include_str!("fixtures/historical_compatibility.tsv");
    assert_eq!(examples.lines().count(), 12);
    for line in examples.lines() {
        let fields: Vec<_> = line.split('\t').collect();
        match fields.as_slice() {
            ["account", input, expected] => {
                let mut out = [0; 32];
                assert_eq!(
                    normalize_account_key(input, &mut out, 128).unwrap(),
                    *expected
                );
            }
            ["recovery", input, expected] => {
                let mut out = [0; 27];
                let padded = format!("\u{feff}\u{2028}{input}\u{3000}");
                assert_eq!(
                    normalize_recovery_key(&padded, &mut out, 128).unwrap(),
                    *expected
                );
                let retained = format!("\u{85}{input}");
                assert_eq!(
                    normalize_recovery_key(&retained, &mut out, 128).unwrap(),
                    retained
                );
            }
            ["item", nonce, expected] => {
                assert!(matches!(*expected, "all" | "legacy" | "reject"));
                let ciphertext = "A".repeat(64);
                let wrap = WrappedKey {
                    ciphertext: &ciphertext,
                    nonce,
                };
                for version in [1, 2] {
                    let item = PersonalItemEnvelope { version, wrap };
                    for new_wrap in [false, true] {
                        let accepted = *expected == "all"
                            || (*expected == "legacy" && version == 1 && !new_wrap);
                        assert_eq!(item.validate(new_wrap).is_ok(), accepted, "{line}");
                    }
                    if item.validate(false).is_ok() {
                        let decoded = item.decode().unwrap();
                        for (index, &byte) in decoded.nonce().iter().enumerate() {
                            assert_eq!(byte, index as u8);
                        }
                    } else {
                        assert!(item.decode().is_err());
                    }
                }
            }
            _ => panic!("unexpected fixture row"),
        }
    }
}

#[test]
fn archive_v1_preserves_browser_bytes_without_changing_item_policy() {
    let archive = BackupV1Metadata {
        format: "zerokey-encrypted-export",
        version: 1,
        algorithm: "aes-256-gcm",
        kdf: "argon2id",
        work: ArgonWorkFactors::BACKUP_V1,
        salt: "AAEC\tAwQF\nBgcICQoLDA0ODx==",
        nonce: "AAECAwQFBgcICQoL",
        ciphertext: "AAECAwQFBgcICQoLDA0ODxA",
    };
    let limits = BackupReadLimits {
        file_bytes: 1024,
        encoded_field_bytes: 64,
        ciphertext_bytes: 17,
    };
    let mut stored = [0xff; 17];
    let frame = archive.decode_into(limits, &mut stored).unwrap();
    assert_eq!(frame.salt, std::array::from_fn(|i| i as u8));
    assert_eq!(frame.nonce, std::array::from_fn(|i| i as u8));
    assert_eq!(stored, std::array::from_fn(|i| i as u8));
}

#[test]
fn organization_json_matches_ecmascript_utf16_order_and_lone_surrogates() {
    let fields: &[(&[u16], Value<'_>)] = &[
        (&[0xe000], Value::Integer(3)),
        (&[0xd83d, 0xdd10], Value::TextUtf16(&[0xdfff])),
        (&[0xd800], Value::Text("e\u{301}")),
    ];
    let mut out = [0; 128];
    assert_eq!(
        write_canonical_json(Value::ObjectUtf16(fields), &mut out).unwrap(),
        "{\"\\ud800\":\"e\u{301}\",\"🔐\":\"\\udfff\",\"\u{e000}\":3}"
    );
}
