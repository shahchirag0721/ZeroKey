use super::*;

use std::{env, future::Future, path::Path, process::Command, task::Waker, time::Instant};
use zerokey_crypto_core::organization::MAX_GRANT_ENCODED_BYTES;
use zerokey_crypto_core::sdk::v1::VaultScope;
use zeroize::Zeroizing;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BindingFixture {
    organization_id: String,
    vault_id: String,
    member_id: String,
    vault_key_version: u64,
    grant_version: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NegativeCases {
    legacy: String,
    duplicate: String,
    unsigned_mutation: String,
    low_order: String,
    changed_tag: String,
    changed_digest: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixture<'a> {
    binding: BindingFixture,
    issuer_member_id: String,
    permissions: OrganizationGrantPermissions,
    hierarchy_schema_version: u32,
    organization_root_key_version: u32,
    wire: String,
    negative: NegativeCases,
    issuer_spki: String,
    recipient_pkcs8: &'a str,
    recipient_spki: String,
    wrong_spki: String,
    shared_vault_key: &'a str,
}

fn complete<T>(future: impl Future<Output = T>) -> T {
    let std::task::Poll::Ready(result) = std::pin::pin!(future).poll(&mut std::task::Context::from_waker(Waker::noop())) else {
        panic!("local native provider unexpectedly suspended");
    };
    result
}

fn scope(context: NativeOrganizationGrantContext<'_>) -> VaultScope<'_> {
    VaultScope::Organization { account: context.account, tenant: context.binding.tenant, vault: context.binding.vault }
}

#[test]
#[ignore = "requires Node 24 for application and backend interoperability"]
fn browser_native_organization_grant_interoperability() {
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let node = env::var_os("ZEROKEY_NODE24").map(std::path::PathBuf::from)
        .unwrap_or_else(|| repo.join("runtime/argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe"));
    let output = Command::new(node)
        .current_dir(&repo)
        .args(["frontend/scripts/verify-native-organization-grant.mjs", "--isolated-native-fixture"])
        .output().expect("launch Node 24 Web Crypto fixture");
    assert!(output.status.success(), "Web Crypto fixture or independent backend verification failed");
    let bytes = Zeroizing::new(output.stdout);
    let fixture: Fixture<'_> = serde_json::from_slice(&bytes).expect("decode synthetic grant fixture");
    let issuer = decode_fixed::<PUBLIC_KEY_DER_BYTES>(&fixture.issuer_spki).unwrap();
    let recipient = decode_fixed::<PUBLIC_KEY_DER_BYTES>(&fixture.recipient_spki).unwrap();
    let recipient_private = Zeroizing::new(Base64::decode_vec(fixture.recipient_pkcs8).unwrap());
    let expected_key = Zeroizing::new(decode_fixed::<KEY_BYTES>(fixture.shared_vault_key).unwrap());
    let wrong = decode_fixed::<PUBLIC_KEY_DER_BYTES>(&fixture.wrong_spki).unwrap();
    let context = NativeOrganizationGrantContext {
        account: "synthetic-account",
        binding: GrantBinding {
            tenant: &fixture.binding.organization_id,
            vault: &fixture.binding.vault_id,
            recipient: &fixture.binding.member_id,
            issuer: &fixture.issuer_member_id,
            vault_generation: fixture.binding.vault_key_version,
            grant_generation: fixture.binding.grant_version,
        },
        permissions: fixture.permissions,
        hierarchy_version: fixture.hierarchy_schema_version,
        organization_root_generation: fixture.organization_root_key_version,
    };
    let ticket = OperationTicket::capture(scope(context), 1, 1).unwrap();
    let retired = OperationTicket::capture(scope(context), 2, 1).unwrap();
    let mut scratch = vec![0; MAX_GRANT_ENCODED_BYTES / 4 * 3];
    verify_organization_grant_signature(context.binding, &fixture.wire, &issuer, &mut scratch).unwrap();
    let mut reader = NativeOrganizationGrantReader::new(context, &issuer, &recipient_private, &recipient).unwrap();
    let start = Instant::now();
    let handle = complete(reader.open(ticket, || (ticket, false), &fixture.wire, &mut scratch)).unwrap();
    let read_us = start.elapsed().as_micros();
    assert!(bool::from(handle._key.ct_eq(&*expected_key)));
    assert_eq!(handle.validate_operation(ticket, ticket, false, context), Ok(()));
    assert_eq!(handle.validate_operation(ticket, retired, false, context), Err(ContractError::RevisionConflict));
    assert_eq!(handle.validate_operation(ticket, ticket, true, context), Err(ContractError::Cancelled));
    let new_generation = GrantBinding { grant_generation: context.binding.grant_generation + 1, ..context.binding };
    assert_eq!(handle.validate_operation(ticket, ticket, false, NativeOrganizationGrantContext {
        binding: new_generation, ..context
    }), Err(ContractError::ScopeMismatch));

    for negative in [&fixture.negative.legacy, &fixture.negative.duplicate, &fixture.negative.unsigned_mutation,
        &fixture.negative.low_order, &fixture.negative.changed_tag, &fixture.negative.changed_digest]
    {
        assert!(complete(reader.open(ticket, || (ticket, false), negative, &mut scratch)).is_err());
    }
    for mutated in [
        NativeOrganizationGrantContext { account: "other-account", ..context },
        NativeOrganizationGrantContext { binding: GrantBinding { tenant: "other-tenant", ..context.binding }, ..context },
        NativeOrganizationGrantContext { binding: GrantBinding { vault: "other-vault", ..context.binding }, ..context },
        NativeOrganizationGrantContext { binding: GrantBinding { issuer: "other-member", ..context.binding }, ..context },
        NativeOrganizationGrantContext { binding: GrantBinding { recipient: "other-recipient", ..context.binding }, ..context },
        NativeOrganizationGrantContext { binding: new_generation, ..context },
        NativeOrganizationGrantContext { organization_root_generation: context.organization_root_generation + 1, ..context },
        NativeOrganizationGrantContext { permissions: OrganizationGrantPermissions { can_write: true, ..context.permissions }, ..context },
    ] {
        let mut other = NativeOrganizationGrantReader::new(mutated, &issuer, &recipient_private, &recipient).unwrap();
        assert!(complete(other.open(ticket, || (ticket, false), &fixture.wire, &mut scratch)).is_err());
    }
    assert!(NativeOrganizationGrantReader::new(context, &issuer, &recipient_private, &wrong).is_err());
    assert!(NativeOrganizationGrantReader::new(context, &recipient, &recipient_private, &recipient).is_err());
    let mut weak_issuer = issuer;
    weak_issuer[PUBLIC_KEY_DER_BYTES - KEY_BYTES..].fill(0);
    assert!(NativeOrganizationGrantReader::new(context, &weak_issuer, &recipient_private, &recipient).is_err());
    let mut calls = 0;
    let result = complete(reader.open(ticket, || {
        calls += 1;
        (if calls == 1 { ticket } else { retired }, false)
    }, &fixture.wire, &mut scratch));
    assert!(matches!(result, Err(WorkflowError::Contract(ContractError::RevisionConflict))));
    println!("PASS: existing application grant opened in Rust, exact key parity verified, safety checks passed. First native read: {read_us} µs");
}
