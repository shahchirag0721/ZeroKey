use zerokey_crypto_core::{
    backup::BackupV1Metadata,
    credentials::{format_account_key, normalize_account_key, normalize_recovery_key},
    envelope::{PersonalItemEnvelope, RootWrapMetadata, WrapPurpose, WrappedKey},
    migration::{
        Delivery, MigrationDecision, PersonalProfileReadback, ReadbackPolicy, RootReadbackProvider,
        VaultProfileMetadata, next_revision, reconcile_transition,
    },
    operation::{OperationTicket, VaultScope},
    organization::{
        EnvelopeSigningBudget, EnvelopeWireEncoding, SignatureDomain, SignatureValue,
        decode_envelope, decode_historical_envelope, write_envelope_signing_text,
        write_signing_text,
    },
    policy::{ArgonWorkFactors, JS_SAFE_INTEGER, RECOVERY_WRAP_CONTEXT},
    provider::{BrowserProviderState, BrowserRoute, OpenPgpRequest},
    resource::{ContractError, admit_browser_queue},
};

const SALT: &str = "AAAAAAAAAAAAAAAAAAAAAA==";
const LEGACY_SALT: &str = "AAAAAAAAAAAA";
const NONCE: &str = "AAAAAAAAAAAAAAAA";
const LEGACY_NONCE: &str = "AAAAAAAAAAAAAAAAAA";
const WRAPPED: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const HISTORICAL: ArgonWorkFactors = ArgonWorkFactors {
    memory_kib: 8193,
    iterations: 2,
    parallelism: 2,
};

#[test]
fn organization_wire_modes_preserve_canonical_and_legacy_text() {
    use EnvelopeWireEncoding::{BrowserCanonical, HistoricalServer};
    let mut output = [0; 16];
    let domain = SignatureDomain::Item;
    assert_eq!(
        decode_envelope(domain, BrowserCanonical, "e30=", &mut output)
            .unwrap()
            .text,
        "{}"
    );
    assert_eq!(
        decode_envelope(
            domain,
            HistoricalServer,
            "\u{feff}e30===\u{2029}",
            &mut output
        )
        .unwrap()
        .text,
        "{}"
    );
    assert_eq!(
        decode_envelope(domain, BrowserCanonical, "e30", &mut output).unwrap_err(),
        ContractError::InvalidEncoding
    );
    assert_eq!(
        decode_envelope(domain, HistoricalServer, "e31=", &mut output).unwrap_err(),
        ContractError::InvalidEncoding
    );
    assert_eq!(
        decode_envelope(domain, BrowserCanonical, "/w==", &mut output).unwrap_err(),
        ContractError::InvalidEncoding
    );
    assert_eq!(output[0], 0);
    let mut short = [0xaa];
    assert_eq!(
        decode_envelope(domain, BrowserCanonical, "e30=", &mut short).unwrap_err(),
        ContractError::OutputLimit
    );
    assert_eq!(short, [0xaa]);
}

#[test]
fn historical_wire_separates_ingress_and_decoded_field_limits() {
    let mut output = [0xaa; 16];
    let domain = SignatureDomain::Grant;
    let wire = "\u{feff}e30===\u{2029}";
    assert_eq!(
        decode_historical_envelope(domain, wire, wire.len() - 1, &mut output).unwrap_err(),
        ContractError::InputLimit
    );
    assert_eq!(output, [0xaa; 16]);
    assert_eq!(
        decode_historical_envelope(domain, wire, wire.len(), &mut output)
            .unwrap()
            .text,
        "{}"
    );
    output.fill(0xaa);
    assert_eq!(
        decode_historical_envelope(domain, "wK8=", 4, &mut output).unwrap_err(),
        ContractError::InvalidEncoding
    );
    assert_eq!(&output[..3], &[0, 0, 0xaa]);
}

#[test]
fn larger_signing_values_require_an_admitted_envelope_budget() {
    let ciphertext = "A".repeat(16_000);
    let value = SignatureValue::Text(&ciphertext);
    let values = [value; 6];
    let item = SignatureValue::Array(&values);
    let mut output = vec![0; 120_000];
    let number_formatter = |_, _: &mut dyn std::fmt::Write| Err(std::fmt::Error);
    assert_eq!(
        write_signing_text(SignatureDomain::Item, item, &mut output),
        Err(ContractError::OutputLimit)
    );
    let budget = EnvelopeSigningBudget::admit(SignatureDomain::Item, 130_000).unwrap();
    let result = write_envelope_signing_text(budget, item, number_formatter, &mut output).unwrap();
    assert!(result.len() > 65_536 && result.len() < budget.canonical_byte_limit());
    assert_eq!(
        EnvelopeSigningBudget::admit(SignatureDomain::Grant, 131_073).unwrap_err(),
        ContractError::InputLimit
    );
    assert_eq!(
        EnvelopeSigningBudget::admit(SignatureDomain::MemberKey, 128).unwrap_err(),
        ContractError::UnsupportedFormat
    );
}

#[test]
fn non_aligned_legacy_recovery_profile_keeps_original_salt() {
    let profile = RootWrapMetadata {
        version: 0,
        purpose: WrapPurpose::Recovery,
        algorithm: "argon2id",
        salt: LEGACY_SALT,
        work: HISTORICAL,
        generation: 0,
    };
    assert_eq!(profile.validate(WrapPurpose::Recovery, true), Ok(profile));
    assert!(profile.validate(WrapPurpose::Recovery, false).is_err());
    assert_eq!(
        profile.validate(WrapPurpose::Master, true),
        Err(ContractError::ScopeMismatch)
    );
    let capped = ArgonWorkFactors {
        memory_kib: 262144,
        ..HISTORICAL
    };
    assert!(capped.browser_supported());
    assert!(
        !ArgonWorkFactors {
            memory_kib: 262145,
            ..capped
        }
        .browser_supported()
    );
}

#[test]
fn legacy_item_nonce_is_admitted_only_on_legacy_read() {
    let wrap = WrappedKey {
        ciphertext: WRAPPED,
        nonce: LEGACY_NONCE,
    };
    let legacy = PersonalItemEnvelope { version: 1, wrap };
    assert_eq!(legacy.validate(false), Ok(legacy));
    assert!(legacy.validate(true).is_err());
    assert!(
        PersonalItemEnvelope { version: 2, wrap }
            .validate(false)
            .is_err()
    );
}

#[test]
fn credential_codecs_preserve_custody_outside_the_parser() {
    let mut out = [0; 32];
    let mut display = [0; 38];
    let body = "01234-56789-01234-56789-01234-56789";
    let normalized = normalize_account_key(body, &mut out, 64).unwrap();
    assert_eq!(normalized, "AK012345678901234567890123456789");
    assert_eq!(
        format_account_key(normalized, &mut display).unwrap(),
        "AK-01234-56789-01234-56789-01234-56789"
    );
    assert_eq!(
        normalize_account_key(body, &mut out, 20),
        Err(ContractError::InputLimit)
    );
    assert!(out.iter().all(|byte| *byte == 0));
    let mut key = [0; 27];
    assert_eq!(
        normalize_recovery_key("\u{feff}aaaaaa-bbbbbb-cccccc-dddddd\t", &mut key, 64).unwrap(),
        "AAAAAA-BBBBBB-CCCCCC-DDDDDD"
    );
    let legacy = "\u{85} MiXeD-🔐 ";
    assert_eq!(
        normalize_recovery_key(legacy, &mut key, 64).unwrap(),
        "\u{85} MiXeD-🔐"
    );
}

#[test]
fn backup_keeps_forgiving_legacy_bytes_but_checks_bounds_before_parsing() {
    let frame = BackupV1Metadata {
        format: "zerokey-encrypted-export",
        version: 1,
        algorithm: "aes-256-gcm",
        kdf: "argon2id",
        work: ArgonWorkFactors::BACKUP_V1,
        salt: SALT,
        nonce: "\tAAAAAAAAAAAAAAAA\n",
        ciphertext: "AAAAAAAAAAAAAAAAAAAAAAA",
    };
    assert_eq!(frame.validate(64), Ok(17));
    assert_eq!(frame.validate(16), Err(ContractError::InputLimit));
    assert_eq!(
        BackupV1Metadata {
            nonce: NONCE,
            ciphertext: SALT,
            ..frame
        }
        .validate(64),
        Err(ContractError::InvalidEncoding)
    );
}

#[test]
fn organization_keys_sort_as_utf16() {
    let entries = [
        ("\u{e000}", SignatureValue::Null),
        ("🧪", SignatureValue::Integer(0)),
    ];
    let mut out = [0; 128];
    assert_eq!(
        write_signing_text(
            SignatureDomain::Item,
            SignatureValue::Object(&entries),
            &mut out
        )
        .unwrap(),
        "zerokey-org-item-envelope-v3-signature\n{\"🧪\":0,\"\u{e000}\":null}"
    );
    let duplicates = [("same", SignatureValue::Null); 2];
    assert_eq!(
        write_signing_text(
            SignatureDomain::Item,
            SignatureValue::Object(&duplicates),
            &mut out
        ),
        Err(ContractError::InvalidEncoding)
    );
}

#[test]
fn persisted_revision_and_root_loss_are_checked_separately() {
    let wrap = WrappedKey {
        ciphertext: WRAPPED,
        nonce: LEGACY_NONCE,
    };
    let committed = VaultProfileMetadata {
        algorithm: "argon2id",
        salt: LEGACY_SALT,
        work: HISTORICAL,
        revision: 1,
        root_generation: Some(1),
        master: wrap,
        recovery: wrap,
        master_profile: None,
        recovery_profile: None,
    };
    let historical = VaultProfileMetadata {
        root_generation: None,
        ..committed
    };
    assert!(!committed.matches_readback(historical, false));
    assert!(committed.matches_readback(historical, true));
    assert!(!committed.matches_readback(
        VaultProfileMetadata {
            revision: 2,
            ..historical
        },
        true
    ));
    assert_eq!(next_revision(JS_SAFE_INTEGER - 1), Ok(JS_SAFE_INTEGER));
    assert_eq!(
        next_revision(JS_SAFE_INTEGER),
        Err(ContractError::RevisionConflict)
    );
}

#[test]
fn native_readback_rechecks_scope_after_the_provider() {
    use core::{
        cell::Cell,
        future::{Future, ready},
        pin::pin,
        task::{Context, Poll, Waker},
    };

    struct Provider<'a>(&'a Cell<bool>);
    impl RootReadbackProvider for Provider<'_> {
        type Error = ContractError;

        fn verify_root(
            &mut self,
            profile: &VaultProfileMetadata<'_>,
        ) -> impl Future<Output = Result<bool, ContractError>> {
            assert_eq!(profile.revision, 2);
            self.0.set(true);
            ready(Ok(true))
        }
    }

    let wrap = WrappedKey {
        ciphertext: WRAPPED,
        nonce: NONCE,
    };
    let profile = VaultProfileMetadata {
        algorithm: "argon2id",
        salt: LEGACY_SALT,
        work: HISTORICAL,
        revision: 2,
        root_generation: Some(1),
        master: wrap,
        recovery: wrap,
        master_profile: None,
        recovery_profile: None,
    };
    let ticket =
        OperationTicket::capture(VaultScope::Personal { account: "fixture" }, 1, 2).unwrap();
    for cancel_after_provider in [false, true] {
        let invoked = Cell::new(false);
        let mut provider = Provider(&invoked);
        let workflow =
            PersonalProfileReadback::prepare(ticket, profile, ReadbackPolicy::Exact).unwrap();
        let mut result = pin!(workflow.verify_with(
            profile,
            || (ticket, cancel_after_provider && invoked.get()),
            &mut provider
        ));
        let expected = if cancel_after_provider {
            Err(ContractError::Cancelled)
        } else {
            Ok(profile)
        };
        assert_eq!(
            result
                .as_mut()
                .poll(&mut Context::from_waker(Waker::noop())),
            Poll::Ready(expected)
        );
        assert!(invoked.get());
    }
}

#[test]
fn provider_admission_checks_context_and_stops_on_failure() {
    assert_eq!(RECOVERY_WRAP_CONTEXT.len(), 33);
    let request = OpenPgpRequest {
        work: ArgonWorkFactors::VAULT_WRAP,
        password_bytes: 16,
        salt_bytes: 16,
        optional_secret_bytes: 0,
        output_bytes: 32,
        context: Some(RECOVERY_WRAP_CONTEXT),
    };
    assert_eq!(
        request.route(BrowserProviderState::VerifiedReady),
        BrowserRoute::OpenPgp
    );
    assert_eq!(
        request.route(BrowserProviderState::Unavailable),
        BrowserRoute::NobleCompatibility
    );
    assert_eq!(
        request.route(BrowserProviderState::DispatchedFailure),
        BrowserRoute::Stop
    );
    assert_eq!(
        request.route(BrowserProviderState::FatalIntegrityFailure),
        BrowserRoute::Stop
    );
    assert_eq!(
        admit_browser_queue(7, true, false),
        Err(ContractError::QueueFull)
    );
    assert_eq!(
        admit_browser_queue(usize::MAX, true, true),
        Err(ContractError::Cancelled)
    );
}

#[test]
fn signing_keeps_lone_utf16_units_and_json_nonfinite_values() {
    let units = [0xd800, 0x20, 0xd83d, 0xde00, 0xdc00];
    let values = [
        SignatureValue::TextUtf16(&units),
        SignatureValue::Number(f64::INFINITY),
    ];
    let mut output = [0; 128];
    let signing = write_signing_text(
        SignatureDomain::Item,
        SignatureValue::Array(&values),
        &mut output,
    )
    .unwrap();
    assert!(signing.ends_with(r#"["\ud800 😀\udc00",null]"#));
}

#[test]
fn retired_vault_scope_cannot_reconcile_a_commit() {
    let scope = VaultScope::Organization {
        account: "account",
        tenant: "tenant",
        vault: "first",
    };
    let prepared = OperationTicket::capture(scope, 1, 1).unwrap();
    let target = OperationTicket::capture(
        VaultScope::Organization {
            account: "account",
            tenant: "tenant",
            vault: "second",
        },
        1,
        1,
    )
    .unwrap();
    assert_eq!(
        reconcile_transition(prepared, target, false, Delivery::Uncertain, false),
        Err(ContractError::ScopeMismatch),
    );
    assert_eq!(
        reconcile_transition(prepared, prepared, true, Delivery::Uncertain, false),
        Err(ContractError::Cancelled),
    );
    assert_eq!(
        reconcile_transition(prepared, prepared, false, Delivery::Uncertain, false),
        Ok(MigrationDecision::ReadCommittedProfile),
    );
}
