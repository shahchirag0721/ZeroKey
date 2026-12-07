//! Native reader for current Web Crypto Organization grants.

use std::future::{Future, ready};

use base64ct::{Base64, Base64UrlUnpadded, Encoding};
use ed25519_dalek::{Signature, VerifyingKey};
use hkdf::Hkdf;
use pkcs8::{
    ObjectIdentifier, PrivateKeyInfo, SubjectPublicKeyInfoRef,
    der::{Decode, asn1::OctetStringRef},
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use x25519_dalek::{PublicKey, StaticSecret};
use zerokey_crypto_core::{
    KdfError,
    generated_policy_v1::{WRAP_NONCE_BYTES, WRAPPED_KEY_BYTES},
    organization::{
        GrantRuntime, SignatureValue, write_canonical_json, write_signing_text,
    },
    sdk::v1::{
        ContractError, DecodedEnvelope, EnvelopeWireEncoding, GrantBinding, GrantMetadata,
        OperationTicket, OrganizationGrantProvider, SignatureDomain, WorkflowError, decode_envelope,
        open_organization_grant,
    },
};

use crate::{KEY_BYTES, Key, NativeError, open_wrapped_key};

const X25519_OID: ObjectIdentifier = ObjectIdentifier::new_unwrap("1.3.101.110");
const ED25519_OID: ObjectIdentifier = ObjectIdentifier::new_unwrap("1.3.101.112");
const PUBLIC_KEY_DER_BYTES: usize = 44;
const MAX_RECIPIENT_PRIVATE_KEY_DER_BYTES: usize = 256;
const MAX_WRAPPED_GRANT_JSON_BYTES: usize = 512;
const SIGNING_BUFFER_BYTES: usize = 16 * 1024;
const GRANT_AAD_DOMAIN: &str = "zerokey-org-vault-key-wrap-v1";

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OrganizationGrantPermissions {
    pub can_read: bool,
    pub can_write: bool,
    pub can_manage: bool,
    pub can_export: bool,
}

/// The platform constructs this context from authenticated state and selects
/// the issuer and recipient keys in that same context.
#[derive(Clone, Copy, Eq, PartialEq)]
pub struct NativeOrganizationGrantContext<'a> {
    pub account: &'a str,
    pub binding: GrantBinding<'a>,
    pub hierarchy_version: u32,
    pub organization_root_generation: u32,
    pub permissions: OrganizationGrantPermissions,
}

/// This key belongs to the account, tenant, vault and epoch that opened it.
/// The client drops the handle when that lifetime ends.
pub struct NativeOrganizationVaultKey<'scope, 'context> {
    opened: OperationTicket<'scope>,
    context: NativeOrganizationGrantContext<'context>,
    _key: Key,
}

impl NativeOrganizationVaultKey<'_, '_> {
    /// Require an active operation within the original vault lifetime.
    pub fn validate_operation(
        &self,
        operation: OperationTicket<'_>,
        current: OperationTicket<'_>,
        cancelled: bool,
        current_context: NativeOrganizationGrantContext<'_>,
    ) -> Result<(), ContractError> {
        self.opened.validate_vault_lifetime(operation)?;
        operation.validate(current, cancelled)?;
        if self.context != current_context {
            return Err(ContractError::ScopeMismatch);
        }
        Ok(())
    }
}

/// A reader owns the typed local recipient key and the verified issuer key.
/// The private key input is a local DER borrow and never enters the wire data.
pub struct NativeOrganizationGrantReader<'a> {
    context: NativeOrganizationGrantContext<'a>,
    issuer_key: VerifyingKey,
    recipient_key: StaticSecret,
    recipient_fingerprint: String,
}

impl<'a> NativeOrganizationGrantReader<'a> {
    pub fn new(
        context: NativeOrganizationGrantContext<'a>,
        issuer_signing_spki: &[u8],
        recipient_private_pkcs8: &[u8],
        recipient_public_spki: &[u8],
    ) -> Result<Self, NativeError> {
        let issuer_key = issuer_key(issuer_signing_spki)?;
        let recipient_key = recipient_key(recipient_private_pkcs8)?;
        let recipient_bytes = curve_public_key(recipient_public_spki, X25519_OID)?;
        if !bool::from(PublicKey::from(&recipient_key).as_bytes().ct_eq(&recipient_bytes)) {
            return Err(NativeError::Authentication);
        }
        let recipient_fingerprint = fingerprint(Base64::encode_string(recipient_public_spki).as_bytes());
        Ok(Self { context, issuer_key, recipient_key, recipient_fingerprint })
    }

    pub async fn open<'scope, 'current>(
        &mut self,
        ticket: OperationTicket<'scope>,
        current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        wire: &str,
        public_scratch: &mut [u8],
    ) -> Result<NativeOrganizationVaultKey<'scope, 'a>, WorkflowError<NativeError>> {
        let account = self.context.account;
        let binding = self.context.binding;
        let key = open_organization_grant(
            &mut LocalGrantProvider(self), ticket, current_scope, account, binding, wire, public_scratch,
        ).await?;
        Ok(NativeOrganizationVaultKey { opened: ticket, context: self.context, _key: key })
    }
}

/// Public-data signature verification for an independently trusted issuer and
/// expected grant scope. Recipient custody and key unwrap are separate checks.
pub fn verify_organization_grant_signature(
    expected: GrantBinding<'_>,
    wire: &str,
    issuer_signing_spki: &[u8],
    public_scratch: &mut [u8],
) -> Result<(), NativeError> {
    let envelope = decode_envelope(SignatureDomain::Grant, EnvelopeWireEncoding::BrowserCanonical, wire, public_scratch)?;
    let grant = parse_grant(envelope, expected)?;
    grant.verify(&issuer_key(issuer_signing_spki)?)
}

struct LocalGrantProvider<'reader, 'context>(&'reader NativeOrganizationGrantReader<'context>);

impl OrganizationGrantProvider for LocalGrantProvider<'_, '_> {
    type VaultKey = Key;
    type Error = NativeError;

    fn verify_and_open_grant(
        &mut self,
        envelope: DecodedEnvelope<'_>,
        expected: GrantBinding<'_>,
    ) -> impl Future<Output = Result<Key, NativeError>> {
        ready(self.open_grant(envelope, expected))
    }
}

impl LocalGrantProvider<'_, '_> {
    fn open_grant(&self, envelope: DecodedEnvelope<'_>, expected: GrantBinding<'_>) -> Result<Key, NativeError> {
        let reader = self.0;
        let grant = parse_grant(envelope, expected)?;
        if expected != reader.context.binding
            || grant.runtime_context.hierarchy_schema_version != reader.context.hierarchy_version
            || grant.runtime_context.organization_root_key_version != reader.context.organization_root_generation
            || grant.permissions != reader.context.permissions
            || !bool::from(grant.recipient_key_fingerprint.as_bytes().ct_eq(reader.recipient_fingerprint.as_bytes()))
        {
            return Err(ContractError::ScopeMismatch.into());
        }
        grant.verify(&reader.issuer_key)?;
        let mut aad_buffer = [0; SIGNING_BUFFER_BYTES];
        let aad = grant.write_aad(&mut aad_buffer)?;
        if !bool::from(grant.aad_digest.as_bytes().ct_eq(fingerprint(aad.as_bytes()).as_bytes())) {
            return Err(NativeError::Authentication);
        }
        let mut wrapped_json = [0; MAX_WRAPPED_GRANT_JSON_BYTES];
        let bytes = Base64::decode(&grant.wrapped_shared_vault_key, &mut wrapped_json)
            .map_err(|_| ContractError::InvalidEncoding)?;
        let wrap: WrappedGrant = serde_json::from_slice(bytes).map_err(|_| ContractError::InvalidEncoding)?;
        let ephemeral_spki = decode_fixed::<PUBLIC_KEY_DER_BYTES>(&wrap.ephemeral_public_key)?;
        let ephemeral = PublicKey::from(curve_public_key(&ephemeral_spki, X25519_OID)?);
        let salt = decode_fixed::<32>(&wrap.salt)?;
        let nonce = decode_fixed::<WRAP_NONCE_BYTES>(&wrap.nonce)?;
        let ciphertext = decode_fixed::<WRAPPED_KEY_BYTES>(&wrap.ciphertext)?;
        let secret = reader.recipient_key.diffie_hellman(&ephemeral);
        if !secret.was_contributory() {
            return Err(NativeError::Authentication);
        }
        let mut wrapping_key = Key::new([0; KEY_BYTES]);
        Hkdf::<Sha256>::new(Some(&salt), secret.as_bytes())
            .expand(aad.as_bytes(), wrapping_key.as_mut())
            .map_err(|_| NativeError::Kdf(KdfError::ProviderFailure))?;
        open_wrapped_key(&wrapping_key, &nonce, aad.as_bytes(), &ciphertext)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Grant {
    v: u32,
    kind: String,
    scope: String,
    alg: String,
    key_wrap_format: String,
    org_id: String,
    vault_id: String,
    member_id: String,
    vault_key_version: u64,
    grant_version: u64,
    permissions: OrganizationGrantPermissions,
    recipient_key_fingerprint: String,
    runtime_context: RuntimeContext,
    wrapped_shared_vault_key: String,
    aad_digest: String,
    issuer_signature: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RuntimeContext {
    kind: String,
    execution_mode: String,
    organization_id: String,
    vault_id: String,
    hierarchy_schema_version: u32,
    organization_root_key_version: u32,
    vault_key_version: u64,
    grant_version: u64,
    issuer_member_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WrappedGrant {
    ciphertext: String,
    ephemeral_public_key: String,
    salt: String,
    nonce: String,
}

fn parse_grant(envelope: DecodedEnvelope<'_>, expected: GrantBinding<'_>) -> Result<Grant, NativeError> {
    let grant: Grant = serde_json::from_str(envelope.text).map_err(|_| ContractError::InvalidEncoding)?;
    let runtime = &grant.runtime_context;
    GrantMetadata {
        version: grant.v,
        kind: &grant.kind,
        scope: &grant.scope,
        algorithm: &grant.alg,
        wrap_format: &grant.key_wrap_format,
        identity: GrantBinding {
            tenant: &grant.org_id,
            vault: &grant.vault_id,
            recipient: &grant.member_id,
            issuer: &runtime.issuer_member_id,
            vault_generation: grant.vault_key_version,
            grant_generation: grant.grant_version,
        },
        runtime: GrantRuntime {
            kind: &runtime.kind,
            execution_mode: &runtime.execution_mode,
            hierarchy_version: runtime.hierarchy_schema_version,
            organization_root_generation: runtime.organization_root_key_version,
            tenant: &runtime.organization_id,
            vault: &runtime.vault_id,
            issuer: &runtime.issuer_member_id,
            vault_generation: runtime.vault_key_version,
            grant_generation: runtime.grant_version,
        },
        can_read: grant.permissions.can_read,
        can_manage: grant.permissions.can_manage,
    }.validate_binding(expected)?;
    Ok(grant)
}

impl Grant {
    fn verify(&self, issuer: &VerifyingKey) -> Result<(), NativeError> {
        use SignatureValue::{Integer, Object, Text};

        let runtime = self.runtime_context.fields();
        let permissions = self.permissions.fields();
        let record = [
            ("v", Integer(self.v.into())),
            ("kind", Text(&self.kind)),
            ("scope", Text(&self.scope)),
            ("alg", Text(&self.alg)),
            ("keyWrapFormat", Text(&self.key_wrap_format)),
            ("orgId", Text(&self.org_id)),
            ("vaultId", Text(&self.vault_id)),
            ("memberId", Text(&self.member_id)),
            ("vaultKeyVersion", Integer(self.vault_key_version as i64)),
            ("grantVersion", Integer(self.grant_version as i64)),
            ("permissions", Object(&permissions)),
            ("recipientKeyFingerprint", Text(&self.recipient_key_fingerprint)),
            ("runtimeContext", Object(&runtime)),
            ("wrappedSharedVaultKey", Text(&self.wrapped_shared_vault_key)),
            ("aadDigest", Text(&self.aad_digest)),
        ];
        let signature = Signature::from_bytes(&decode_fixed::<64>(&self.issuer_signature)?);
        let mut canonical = [0; SIGNING_BUFFER_BYTES];
        let message = write_signing_text(SignatureDomain::Grant, Object(&record), &mut canonical)?;
        issuer.verify_strict(message.as_bytes(), &signature).map_err(|_| NativeError::Authentication)
    }

    fn write_aad<'a>(&self, output: &'a mut [u8]) -> Result<&'a str, ContractError> {
        use SignatureValue::{Integer, Object, Text};

        let runtime = self.runtime_context.fields();
        let permissions = self.permissions.fields();
        write_canonical_json(Object(&[
            ("domain", Text(GRANT_AAD_DOMAIN)),
            ("organizationId", Text(&self.org_id)),
            ("vaultId", Text(&self.vault_id)),
            ("memberId", Text(&self.member_id)),
            ("vaultKeyVersion", Integer(self.vault_key_version as i64)),
            ("grantVersion", Integer(self.grant_version as i64)),
            ("runtimeContext", Object(&runtime)),
            ("permissions", Object(&permissions)),
            ("recipientKeyFingerprint", Text(&self.recipient_key_fingerprint)),
        ]), output)
    }
}

impl RuntimeContext {
    fn fields(&self) -> [(&'static str, SignatureValue<'_>); 9] {
        use SignatureValue::{Integer, Text};
        [
            ("kind", Text(&self.kind)),
            ("executionMode", Text(&self.execution_mode)),
            ("organizationId", Text(&self.organization_id)),
            ("vaultId", Text(&self.vault_id)),
            ("hierarchySchemaVersion", Integer(self.hierarchy_schema_version.into())),
            ("organizationRootKeyVersion", Integer(self.organization_root_key_version.into())),
            ("vaultKeyVersion", Integer(self.vault_key_version as i64)),
            ("grantVersion", Integer(self.grant_version as i64)),
            ("issuerMemberId", Text(&self.issuer_member_id)),
        ]
    }
}

impl OrganizationGrantPermissions {
    fn fields(self) -> [(&'static str, SignatureValue<'static>); 4] {
        use SignatureValue::Boolean;
        [
            ("canRead", Boolean(self.can_read)),
            ("canWrite", Boolean(self.can_write)),
            ("canManage", Boolean(self.can_manage)),
            ("canExport", Boolean(self.can_export)),
        ]
    }
}

fn fingerprint(bytes: &[u8]) -> String {
    Base64UrlUnpadded::encode_string(&Sha256::digest(bytes))
}

fn decode_fixed<const N: usize>(encoded: &str) -> Result<[u8; N], ContractError> {
    let mut output = [0; N];
    let value = Base64::decode(encoded, &mut output).map_err(|_| ContractError::InvalidEncoding)?;
    if value.len() != N {
        return Err(ContractError::InvalidEncoding);
    }
    Ok(output)
}

fn curve_public_key(der: &[u8], oid: ObjectIdentifier) -> Result<[u8; KEY_BYTES], ContractError> {
    if der.len() != PUBLIC_KEY_DER_BYTES {
        return Err(ContractError::InvalidEncoding);
    }
    let value = SubjectPublicKeyInfoRef::try_from(der).map_err(|_| ContractError::InvalidEncoding)?;
    if value.algorithm.oid != oid || value.algorithm.parameters.is_some() {
        return Err(ContractError::InvalidEncoding);
    }
    value.subject_public_key.as_bytes().and_then(|bytes| bytes.try_into().ok()).ok_or(ContractError::InvalidEncoding)
}

fn issuer_key(der: &[u8]) -> Result<VerifyingKey, NativeError> {
    let key = VerifyingKey::from_bytes(&curve_public_key(der, ED25519_OID)?)
        .map_err(|_| ContractError::InvalidEncoding)?;
    if key.is_weak() {
        return Err(NativeError::Authentication);
    }
    Ok(key)
}

fn recipient_key(der: &[u8]) -> Result<StaticSecret, NativeError> {
    if der.len() > MAX_RECIPIENT_PRIVATE_KEY_DER_BYTES {
        return Err(ContractError::InputLimit.into());
    }
    let value = PrivateKeyInfo::try_from(der).map_err(|_| ContractError::InvalidEncoding)?;
    if value.algorithm.oid != X25519_OID || value.algorithm.parameters.is_some() {
        return Err(ContractError::InvalidEncoding.into());
    }
    let octets = OctetStringRef::from_der(value.private_key).map_err(|_| ContractError::InvalidEncoding)?;
    let key = StaticSecret::from(<[u8; KEY_BYTES]>::try_from(octets.as_bytes()).map_err(|_| ContractError::InvalidEncoding)?);
    if let Some(public_key) = value.public_key
        && !bool::from(PublicKey::from(&key).as_bytes().ct_eq(public_key))
    {
        return Err(NativeError::Authentication);
    }
    Ok(key)
}

#[cfg(test)]
mod tests;
