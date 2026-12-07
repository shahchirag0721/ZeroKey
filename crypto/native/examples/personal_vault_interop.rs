//! Test-only consumer of the real SDK, using the application-generated synthetic fixture.
use std::{
    cell::Cell,
    env, fs,
    future::Future,
    pin::pin,
    task::{Context, Poll, Waker},
    time::Instant,
};

use base64ct::{Base64, Encoding};
use serde_json::{Value, json};
use subtle::ConstantTimeEq;
use zerokey_crypto_core::sdk::v1::{
    ArgonWorkFactors, BackupReadLimits, BackupV1Metadata, ContractError, OperationTicket,
    PersonalField, PersonalFieldToSeal, PersonalItemEnvelope, PersonalProfileReadback,
    ReadbackPolicy, RecoveryReadbackCredentials, RootCredentials, RootWrapMetadata,
    VaultProfileMetadata, VaultScope, WorkflowError, WrapPurpose, WrappedKey,
    derive_password_proof, open_backup_v1, open_recovery_kit_v1, seal_backup_v1,
    unlock_personal_vault,
};
use zerokey_sdk_native::{
    NativeBackupCipher, NativeError, NativeKitReader, NativePersonalVault,
    VaultBootstrapCredentials, bootstrap_personal_vault,
};

fn run<T>(future: impl Future<Output = T>) -> T {
    let mut future = pin!(future);
    let Poll::Ready(result) = future
        .as_mut()
        .poll(&mut Context::from_waker(Waker::noop()))
    else {
        panic!("native test provider unexpectedly suspended");
    };
    result
}

fn text(value: &Value) -> &str {
    value.as_str().expect("fixture string")
}
fn number(value: &Value) -> u64 {
    value.as_u64().expect("fixture integer")
}
fn n32(value: &Value) -> u32 {
    number(value).try_into().expect("fixture u32")
}

fn wrap_metadata(value: &Value, purpose: WrapPurpose) -> Option<RootWrapMetadata<'_>> {
    value.as_object()?;
    Some(RootWrapMetadata {
        version: n32(&value["version"]),
        purpose,
        algorithm: text(&value["algorithm"]),
        salt: text(&value["salt"]),
        generation: number(&value["generation"]),
        work: work(value),
    })
}

fn work(value: &Value) -> ArgonWorkFactors {
    ArgonWorkFactors {
        memory_kib: n32(&value["memoryKib"]),
        iterations: n32(&value["iterations"]),
        parallelism: n32(&value["parallelism"]),
    }
}

fn profile(value: &Value) -> VaultProfileMetadata<'_> {
    VaultProfileMetadata {
        algorithm: text(&value["kdfAlgorithm"]),
        salt: text(&value["kdfSalt"]),
        work: ArgonWorkFactors {
            memory_kib: n32(&value["argon2MemoryKib"]),
            iterations: n32(&value["argon2Iterations"]),
            parallelism: n32(&value["argon2Parallelism"]),
        },
        revision: number(&value["keyVersion"]),
        root_generation: value["rootGeneration"].as_u64(),
        master: WrappedKey {
            ciphertext: text(&value["vaultKeyWrappedByMaster"]),
            nonce: text(&value["masterWrapNonce"]),
        },
        recovery: WrappedKey {
            ciphertext: text(&value["vaultKeyWrappedByRecovery"]),
            nonce: text(&value["recoveryWrapNonce"]),
        },
        master_profile: wrap_metadata(&value["masterWrapProfile"], WrapPurpose::Master),
        recovery_profile: wrap_metadata(&value["recoveryWrapProfile"], WrapPurpose::Recovery),
    }
}

fn encode_profile(profile: VaultProfileMetadata<'_>) -> Value {
    let wrap = |metadata: RootWrapMetadata<'_>, purpose: &str| {
        json!({
            "version": metadata.version, "purpose": purpose, "algorithm": metadata.algorithm,
            "salt": metadata.salt, "generation": metadata.generation,
            "memoryKib": metadata.work.memory_kib, "iterations": metadata.work.iterations,
            "parallelism": metadata.work.parallelism,
        })
    };
    json!({
        "kdfAlgorithm": profile.algorithm, "kdfSalt": profile.salt, "keyVersion": profile.revision,
        "rootGeneration": profile.root_generation, "argon2MemoryKib": profile.work.memory_kib,
        "argon2Iterations": profile.work.iterations, "argon2Parallelism": profile.work.parallelism,
        "vaultKeyWrappedByMaster": profile.master.ciphertext, "masterWrapNonce": profile.master.nonce,
        "vaultKeyWrappedByRecovery": profile.recovery.ciphertext, "recoveryWrapNonce": profile.recovery.nonce,
        "masterWrapProfile": wrap(profile.master_profile.unwrap(), "master"),
        "recoveryWrapProfile": wrap(profile.recovery_profile.unwrap(), "recovery"),
    })
}

fn envelope(value: &Value) -> PersonalItemEnvelope<'_> {
    PersonalItemEnvelope {
        version: n32(&value["itemEncVersion"]),
        wrap: WrappedKey {
            ciphertext: text(&value["wrappedItemKey"]),
            nonce: text(&value["itemKeyWrapNonce"]),
        },
    }
}

fn ticket(account: &str, epoch: u64, operation: u64) -> OperationTicket<'_> {
    OperationTicket::capture(VaultScope::Personal { account }, epoch, operation).unwrap()
}

fn main() {
    let args: Vec<_> = env::args_os().collect();
    assert_eq!(
        args.len(),
        3,
        "explicit synthetic fixture and result paths are required"
    );
    let fixture: Value = serde_json::from_slice(&fs::read(&args[1]).unwrap()).unwrap();
    let mut provider = NativePersonalVault;
    let initial = ticket("synthetic-fixture", 1, 1);
    let operation = ticket("synthetic-fixture", 1, 2);
    let master = || RootCredentials::Master {
        passphrase: text(&fixture["passphrase"]),
        account_key: Some(text(&fixture["account"])),
    };
    let mut working = [0x55; 8192];
    let browser_envelope = envelope(&fixture["envelope"]);
    let browser_ciphertext = Base64::decode_vec(text(&fixture["encrypted"]["ciphertext"])).unwrap();
    let browser_nonce = Base64::decode_vec(text(&fixture["encrypted"]["nonce"])).unwrap();
    let aad = text(&fixture["aad"]);
    let field = || PersonalField {
        ciphertext_and_tag: &browser_ciphertext,
        nonce: &browser_nonce,
        expected_aad: aad.as_bytes(),
    };
    let mut elapsed = Vec::new();
    for (profile_name, recovery) in [
        ("current", false),
        ("current", true),
        ("legacy", false),
        ("legacy", true),
    ] {
        let credentials = if recovery {
            RootCredentials::Recovery {
                key: text(&fixture["recovery"]),
            }
        } else {
            master()
        };
        let start = Instant::now();
        let mut unlocked = run(unlock_personal_vault(
            &mut provider,
            initial,
            || (initial, false),
            profile(&fixture[profile_name]),
            credentials,
            &mut working,
        ))
        .unwrap();
        let unlock_ms = start.elapsed().as_secs_f64() * 1000.0;
        assert!(working.iter().all(|byte| *byte == 0));
        let generation = unlocked.root_generation();
        let start = Instant::now();
        let opened = run(unlocked.open_item_field(
            operation,
            || (operation, false),
            generation,
            browser_envelope,
            field(),
        ))
        .unwrap();
        assert_eq!(opened.as_bytes(), text(&fixture["webText"]).as_bytes());
        elapsed.push(json!({"profile": profile_name, "recovery": recovery, "unlockMs": unlock_ms, "itemMs": start.elapsed().as_secs_f64() * 1000.0 }));
        assert!(matches!(
            run(unlocked.open_item_field(
                operation,
                || (operation, false),
                generation,
                browser_envelope,
                PersonalField {
                    expected_aad: b"wrong-item-binding",
                    ..field()
                }
            )),
            Err(WorkflowError::Provider(NativeError::Authentication))
        ));
        let stale = ticket("synthetic-fixture", 2, 2);
        let reads = Cell::new(0);
        let current = || {
            let count = reads.get() + 1;
            reads.set(count);
            (if count >= 2 { stale } else { operation }, false)
        };
        assert!(matches!(
            run(unlocked.open_item_field(
                operation,
                current,
                generation,
                browser_envelope,
                field()
            )),
            Err(WorkflowError::Contract(ContractError::RevisionConflict))
        ));
    }
    let start = Instant::now();
    let proof = run(derive_password_proof(
        &mut provider,
        initial,
        || (initial, false),
        work(&fixture["proofWork"]),
        text(&fixture["legacy"]["kdfSalt"]),
        master(),
        &mut working,
    ))
    .unwrap();
    let proof_ms = start.elapsed().as_secs_f64() * 1000.0;
    assert!(bool::from(
        proof
            .as_bytes()
            .as_slice()
            .ct_eq(&Base64::decode_vec(text(&fixture["proof"])).unwrap())
    ));
    assert!(working.iter().all(|byte| *byte == 0));
    drop(proof);

    let kit = Base64::decode_vec(text(&fixture["protectionKit"])).unwrap();
    let mut reader = NativeKitReader::new(text(&fixture["protection"])).unwrap();
    let start = Instant::now();
    let credentials = run(open_recovery_kit_v1(
        &mut reader,
        initial,
        || (initial, false),
        &kit,
    ))
    .unwrap();
    let kit_ms = start.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(credentials.recovery_key(), text(&fixture["recovery"]));
    let mut wrong = NativeKitReader::new("wrong synthetic protection passphrase").unwrap();
    assert!(matches!(
        run(open_recovery_kit_v1(
            &mut wrong,
            initial,
            || (initial, false),
            &kit
        )),
        Err(WorkflowError::Provider(NativeError::Authentication))
    ));
    let mut changed_header = kit.clone();
    changed_header[26] ^= 1;
    assert!(matches!(
        run(open_recovery_kit_v1(
            &mut reader,
            initial,
            || (initial, false),
            &changed_header
        )),
        Err(WorkflowError::Provider(NativeError::Authentication))
    ));

    let mut unlocked = run(unlock_personal_vault(
        &mut provider,
        initial,
        || (initial, false),
        profile(&fixture["current"]),
        RootCredentials::Master {
            passphrase: text(&fixture["passphrase"]),
            account_key: Some(credentials.account_key()),
        },
        &mut working,
    ))
    .unwrap();
    let upgraded = profile(&fixture["upgraded"]);
    let other_root = profile(&fixture["other"]);
    let prepare = |metadata| {
        PersonalProfileReadback::prepare(operation, metadata, ReadbackPolicy::Exact).unwrap()
    };
    let start = Instant::now();
    run(unlocked.verify_unchanged_root_readback(
        operation,
        || (operation, false),
        prepare(upgraded),
        upgraded,
        master(),
        &mut working,
    ))
    .unwrap();
    let upgrade_readback_ms = start.elapsed().as_secs_f64() * 1000.0;
    assert!(matches!(
        run(unlocked.verify_unchanged_root_readback(
            operation,
            || (operation, false),
            prepare(upgraded),
            other_root,
            master(),
            &mut working
        )),
        Err(WorkflowError::Contract(ContractError::RevisionConflict))
    ));
    assert!(matches!(
        run(unlocked.verify_unchanged_root_readback(
            operation,
            || (operation, false),
            prepare(other_root),
            other_root,
            master(),
            &mut working
        )),
        Err(WorkflowError::Contract(ContractError::InvalidProfile))
    ));
    let recovered = profile(&fixture["recovered"]);
    let reset = |recovery_key| RecoveryReadbackCredentials {
        passphrase: text(&fixture["resetPassphrase"]),
        account_key: Some(text(&fixture["account"])),
        recovery_key,
    };
    let start = Instant::now();
    run(unlocked.verify_recovery_readback(
        operation,
        || (operation, false),
        prepare(recovered),
        recovered,
        reset(text(&fixture["resetRecovery"])),
        &mut working,
    ))
    .unwrap();
    let recovery_readback_ms = start.elapsed().as_secs_f64() * 1000.0;
    assert!(matches!(
        run(unlocked.verify_recovery_readback(
            operation,
            || (operation, false),
            prepare(recovered),
            recovered,
            reset(text(&fixture["recovery"])),
            &mut working
        )),
        Err(WorkflowError::Provider(NativeError::Authentication))
    ));
    assert!(working.iter().all(|byte| *byte == 0));
    let bindings = [
        text(&fixture["nativeBindings"][0]),
        text(&fixture["nativeBindings"][1]),
    ];
    let fields = bindings.map(|binding| PersonalFieldToSeal {
        plaintext: text(&fixture["nativeText"]).as_bytes(),
        aad: binding.as_bytes(),
    });
    let generation = unlocked.root_generation();
    let start = Instant::now();
    let sealed =
        run(unlocked.seal_item_fields(operation, || (operation, false), generation, &fields))
            .unwrap();
    let seal_ms = start.elapsed().as_secs_f64() * 1000.0;
    let (version, wrapped, nonce) = sealed.encoded_envelope();
    let encrypted = sealed.fields.iter().map(|field| json!({"nonce": Base64::encode_string(&field.nonce), "ciphertext": Base64::encode_string(&field.ciphertext_and_tag)})).collect::<Vec<_>>();
    assert_ne!(sealed.fields[0].nonce, sealed.fields[1].nonce);
    drop(unlocked);
    let bootstrap_credentials = || VaultBootstrapCredentials {
        passphrase: text(&fixture["passphrase"]),
        account_key: text(&fixture["account"]),
        recovery_key: text(&fixture["recovery"]),
    };
    assert!(matches!(
        run(bootstrap_personal_vault(
            &mut provider,
            initial,
            || (operation, false),
            bootstrap_credentials()
        )),
        Err(WorkflowError::Contract(ContractError::RevisionConflict))
    ));
    let start = Instant::now();
    let bootstrap = run(bootstrap_personal_vault(
        &mut provider,
        initial,
        || (initial, false),
        bootstrap_credentials(),
    ))
    .unwrap();
    let bootstrap_ms = start.elapsed().as_secs_f64() * 1000.0;
    let metadata = bootstrap.metadata().validate().unwrap();
    assert_ne!(metadata.master.nonce, metadata.recovery.nonce);
    let mut created = run(unlock_personal_vault(
        &mut provider,
        initial,
        || (initial, false),
        metadata,
        master(),
        &mut working,
    ))
    .unwrap();
    let created_item = run(created.seal_item_fields(
        operation,
        || (operation, false),
        created.root_generation(),
        &fields[..1],
    ))
    .unwrap();
    let (created_version, created_wrapped, created_nonce) = created_item.encoded_envelope();
    let field = &created_item.fields[0];
    let generated = json!({
        "profile": encode_profile(metadata),
        "envelope": { "itemEncVersion": created_version, "wrappedItemKey": created_wrapped, "itemKeyWrapNonce": created_nonce },
        "field": { "nonce": Base64::encode_string(&field.nonce), "ciphertext": Base64::encode_string(&field.ciphertext_and_tag) },
    });
    let archive_payload = text(&fixture["archivePayload"]).as_bytes();
    let archive = &fixture["archive"];
    let limits = BackupReadLimits {
        file_bytes: 65536,
        encoded_field_bytes: 32768,
        ciphertext_bytes: 24576,
    };
    let mut backup =
        NativeBackupCipher::new(text(&fixture["archivePassphrase"]), limits, |bytes| {
            bytes == archive_payload
        });
    let frame = BackupV1Metadata {
        format: text(&archive["format"]),
        version: n32(&archive["version"]),
        algorithm: text(&archive["algorithm"]),
        kdf: text(&archive["kdf"]["name"]),
        work: work(&archive["kdf"]),
        salt: text(&archive["kdf"]["salt"]),
        nonce: text(&archive["iv"]),
        ciphertext: text(&archive["ciphertext"]),
    };
    let start = Instant::now();
    let imported = run(open_backup_v1(
        &mut backup,
        operation,
        || (operation, false),
        archive.to_string().len(),
        frame,
        limits,
    ))
    .unwrap();
    assert_eq!(imported.as_bytes(), archive_payload);
    let backup_open_ms = start.elapsed().as_secs_f64() * 1000.0;
    assert!(matches!(
        run(open_backup_v1(
            &mut backup,
            operation,
            || (operation, false),
            65537,
            frame,
            limits
        )),
        Err(WorkflowError::Contract(ContractError::InputLimit))
    ));
    let start = Instant::now();
    let archived = run(seal_backup_v1(
        &mut backup,
        operation,
        || (operation, false),
        archive_payload,
    ))
    .unwrap();
    let backup_seal_ms = start.elapsed().as_secs_f64() * 1000.0;
    let encrypted_backup = archived.metadata();
    fs::write(&args[2], serde_json::to_vec(&json!({
        "envelope": {"itemEncVersion":version,"wrappedItemKey":wrapped,"itemKeyWrapNonce":nonce},"fields":encrypted,
        "generated": generated,
        "archive": {"format":encrypted_backup.format,"version":encrypted_backup.version,"algorithm":encrypted_backup.algorithm,
            "kdf":{"name":encrypted_backup.kdf,"memoryKib":encrypted_backup.work.memory_kib,"iterations":encrypted_backup.work.iterations,
                "parallelism":encrypted_backup.work.parallelism,"salt":encrypted_backup.salt},
            "iv":encrypted_backup.nonce,"ciphertext":encrypted_backup.ciphertext}
    })).unwrap()).unwrap();
    println!(
        "{}",
        json!({ "result": "passed", "profileCases": elapsed, "proofMs": proof_ms, "kitMs": kit_ms, "twoFieldSealMs": seal_ms, "bootstrapMs": bootstrap_ms,
            "upgradeReadbackMs": upgrade_readback_ms, "recoveryReadbackMs": recovery_readback_ms,
            "backupOpenMs": backup_open_ms, "backupSealMs": backup_seal_ms })
    );
}
