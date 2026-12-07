//! Synthetic-only synchronous provider bridge. Never linked into the SDK
//! browser adapter. The host supplies pre-created fixture keys and WebCrypto
//! or Node native cryptographic verification for the fixture.
use super::{Error, Reader, TestResult};
use core::{
    cell::Cell,
    future::{Future, ready},
    pin::pin,
    task::{Context, Poll, Waker},
};
use zerokey_crypto_core::sdk::mobile_readback;
use zerokey_crypto_core::sdk::v1::{
    Argon2idProfile, ArtifactProvider, AuthProofProvider, BackupReadLimits, BackupV1Metadata,
    KdfInput, RecoveryKitV1Frame, derive_password_proof, open_backup_v1, open_recovery_kit_v1,
};
use zerokey_crypto_core::sdk::v1::{
    OperationTicket, PersonalItemEnvelope, PersonalVaultProvider, RootCredentials, RootOpenRequest,
    VaultScope, WorkflowError, unlock_personal_vault,
};

unsafe extern "C" {
    fn test_open_root(
        password: *const u8,
        password_len: usize,
        salt: *const u8,
        salt_len: usize,
        context: *const u8,
        context_len: usize,
        nonce: *const u8,
        nonce_len: usize,
        ciphertext: *const u8,
        aad: *const u8,
        aad_len: usize,
        memory_kib: u32,
        iterations: u32,
        lanes: u32,
    ) -> i32;
    fn test_open_item(
        ciphertext: *const u8,
        ciphertext_len: usize,
        nonce: *const u8,
        nonce_len: usize,
        version: u32,
    ) -> i32;
    fn test_open_artifact(
        kind: u32,
        bytes: *const u8,
        length: usize,
        nonce: *const u8,
        nonce_len: usize,
        aad: *const u8,
        aad_len: usize,
    ) -> i32;
    fn test_password_proof(
        password: *const u8,
        password_len: usize,
        salt: *const u8,
        salt_len: usize,
        memory: u32,
        passes: u32,
        lanes: u32,
    ) -> i32;
    fn test_verify_grant(decoded: *const u8, length: usize) -> i32;
}

impl zerokey_crypto_core::sdk::v1::OrganizationGrantProvider for Provider<'_> {
    type VaultKey = ();
    type Error = ();

    fn verify_and_open_grant(
        &mut self,
        envelope: zerokey_crypto_core::organization::DecodedEnvelope<'_>,
        _: zerokey_crypto_core::sdk::v1::GrantBinding<'_>,
    ) -> impl Future<Output = Result<(), ()>> {
        // Synthetic boundary only. The host authenticates a fixture signature.
        let accepted =
            unsafe { test_verify_grant(envelope.text.as_ptr(), envelope.text.len()) } == 1;
        if self.retire == 1 {
            self.cancelled.set(true);
        }
        ready(if accepted { Ok(()) } else { Err(()) })
    }
}

struct Provider<'a> {
    cancelled: &'a Cell<bool>,
    retire: u32,
}

impl PersonalVaultProvider for Provider<'_> {
    type Root = ();
    type ItemKey = ();
    type Error = ();

    fn open_root(&mut self, request: RootOpenRequest<'_>) -> impl Future<Output = Result<(), ()>> {
        let key = request.input;
        // All borrowed slices are valid for the synchronous synthetic import.
        let authenticated = unsafe {
            test_open_root(
                key.password.as_ptr(),
                key.password.len(),
                key.salt.as_ptr(),
                key.salt.len(),
                key.associated_data.as_ptr(),
                key.associated_data.len(),
                request.nonce.as_ptr(),
                request.nonce.len(),
                request.ciphertext_and_tag.as_ptr(),
                request.aad.as_ptr(),
                request.aad.len(),
                request.profile.memory_kib(),
                request.profile.passes(),
                request.profile.lanes(),
            )
        };
        if self.retire == 1 {
            self.cancelled.set(true);
        }
        ready(if authenticated == 1 { Ok(()) } else { Err(()) })
    }

    fn open_item_key(
        &mut self,
        _: &(),
        envelope: PersonalItemEnvelope<'_>,
    ) -> impl Future<Output = Result<(), ()>> {
        let wrap = envelope.wrap;
        let authenticated = unsafe {
            test_open_item(
                wrap.ciphertext.as_ptr(),
                wrap.ciphertext.len(),
                wrap.nonce.as_ptr(),
                wrap.nonce.len(),
                envelope.version,
            )
        };
        if self.retire == 2 {
            self.cancelled.set(true);
        }
        ready(if authenticated == 1 { Ok(()) } else { Err(()) })
    }
}

impl ArtifactProvider for Provider<'_> {
    type RestoredBackup = ();
    type RecoveryCredentials = ();
    type Error = ();

    fn open_backup(
        &mut self,
        frame: BackupV1Metadata<'_>,
        _: usize,
    ) -> impl Future<Output = Result<(), ()>> {
        // The synchronous synthetic import retains no pointer.
        let result = unsafe {
            test_open_artifact(
                0,
                frame.ciphertext.as_ptr(),
                frame.ciphertext.len(),
                frame.nonce.as_ptr(),
                frame.nonce.len(),
                core::ptr::null(),
                0,
            )
        };
        if self.retire == 1 {
            self.cancelled.set(true);
        }
        ready(if result == 1 { Ok(()) } else { Err(()) })
    }

    fn open_recovery_kit(
        &mut self,
        frame: RecoveryKitV1Frame<'_>,
    ) -> impl Future<Output = Result<(), ()>> {
        let header = frame.header();
        let ciphertext = frame.ciphertext_and_tag();
        let result = unsafe {
            test_open_artifact(
                1,
                ciphertext.as_ptr(),
                ciphertext.len(),
                header.nonce().as_ptr(),
                header.nonce().len(),
                header.header_bytes().as_ptr(),
                header.header_bytes().len(),
            )
        };
        if self.retire == 1 {
            self.cancelled.set(true);
        }
        ready(if result == 1 { Ok(()) } else { Err(()) })
    }
}

impl AuthProofProvider for Provider<'_> {
    type Proof = ();
    type Error = ();

    fn derive_password_proof(
        &mut self,
        profile: Argon2idProfile,
        input: KdfInput<'_>,
    ) -> impl Future<Output = Result<(), ()>> {
        assert!(
            input.secret.is_empty()
                && input.associated_data.is_empty()
                && profile.output_bytes() == 32
        );
        let result = unsafe {
            test_password_proof(
                input.password.as_ptr(),
                input.password.len(),
                input.salt.as_ptr(),
                input.salt.len(),
                profile.memory_kib(),
                profile.passes(),
                profile.lanes(),
            )
        };
        if self.retire == 1 {
            self.cancelled.set(true);
        }
        ready(if result == 1 { Ok(()) } else { Err(()) })
    }
}

fn completed<F: Future<Output = Result<T, WorkflowError<()>>>, T>(future: F) -> TestResult<T> {
    let mut future = pin!(future);
    match future
        .as_mut()
        .poll(&mut Context::from_waker(Waker::noop()))
    {
        Poll::Ready(Ok(value)) => Ok(value),
        Poll::Ready(Err(WorkflowError::Contract(error))) => Err(error),
        Poll::Ready(Err(WorkflowError::Provider(()))) => Err(Error::InvalidProfile),
        Poll::Pending => Err(Error::UnsupportedFormat),
    }
}

pub(super) fn evaluate(reader: &mut Reader<'_>) -> TestResult<usize> {
    let retire = reader.u32()?;
    let credentials = match reader.u32()? {
        0 => RootCredentials::Master {
            passphrase: reader.text()?,
            account_key: reader.optional(Reader::text)?,
        },
        1 => RootCredentials::Recovery {
            key: reader.text()?,
        },
        _ => return Err(Error::UnsupportedFormat),
    };
    let profile = reader.vault()?;
    let generation = reader.u64()?;
    let item = PersonalItemEnvelope {
        version: reader.u32()?,
        wrap: reader.wrap()?,
    };
    if !reader.0.is_empty() {
        return Err(Error::InvalidEncoding);
    }
    let scope = VaultScope::Personal {
        account: "synthetic-native-sdk",
    };
    let unlock = OperationTicket::capture(scope, 1, 1)?;
    let open = OperationTicket::capture(scope, 1, 2)?;
    let cancelled = Cell::new(retire == 3);
    let mut provider = Provider {
        cancelled: &cancelled,
        retire,
    };
    let mut scratch = [0xaa; 1024];
    let result = completed(unlock_personal_vault(
        &mut provider,
        unlock,
        || (unlock, cancelled.get()),
        profile,
        credentials,
        &mut scratch,
    ));
    if scratch.iter().any(|byte| *byte != 0) {
        return Err(Error::InvalidEncoding);
    }
    completed(result?.open_item_key(open, || (open, cancelled.get()), generation, item))?;
    Ok(0)
}

pub(super) fn mobile_status(reader: &mut Reader<'_>, output: &mut [u8]) -> TestResult<usize> {
    let version = reader.u32()?;
    let phase = u8::try_from(reader.u32()?).map_err(|_| Error::InvalidEncoding)?;
    let length = reader.u32()? as usize;
    let frame = reader.bytes(length)?;
    let slot = output.first_mut().ok_or(Error::OutputLimit)?;
    *slot = mobile_readback::check(version, phase, frame) as u8;
    Ok(1)
}

pub(super) fn open_artifact(reader: &mut Reader<'_>) -> TestResult<usize> {
    let retire = reader.u32()?;
    let format = reader.u32()?;
    let size = reader.u32()? as usize;
    let scope = OperationTicket::capture(
        VaultScope::Personal {
            account: "synthetic-native-sdk",
        },
        1,
        1,
    )?;
    let cancelled = Cell::new(false);
    let mut provider = Provider {
        retire,
        cancelled: &cancelled,
    };
    match format {
        0 => {
            let frame = reader.backup()?;
            if !reader.0.is_empty() {
                return Err(Error::InvalidEncoding);
            }
            let limits = BackupReadLimits {
                file_bytes: 2048,
                encoded_field_bytes: 1024,
                ciphertext_bytes: 768,
            };
            completed(open_backup_v1(
                &mut provider,
                scope,
                || (scope, cancelled.get()),
                size,
                frame,
                limits,
            ))?;
        }
        1 => {
            let frame = reader.bytes(size)?;
            if !reader.0.is_empty() {
                return Err(Error::InvalidEncoding);
            }
            completed(open_recovery_kit_v1(
                &mut provider,
                scope,
                || (scope, cancelled.get()),
                frame,
            ))?;
        }
        _ => return Err(Error::UnsupportedFormat),
    }
    Ok(0)
}

pub(super) fn check_password_proof(reader: &mut Reader<'_>) -> TestResult<usize> {
    let retire = reader.u32()?;
    let work = reader.work()?;
    let salt = reader.text()?;
    let passphrase = reader.text()?;
    let account_key = reader.optional(Reader::text)?;
    if !reader.0.is_empty() {
        return Err(Error::InvalidEncoding);
    }
    let scope = OperationTicket::capture(
        VaultScope::Personal {
            account: "synthetic-native-sdk",
        },
        1,
        1,
    )?;
    let cancelled = Cell::new(retire == 3);
    let mut scratch = [0xaa; 1024];
    let mut provider = Provider {
        retire,
        cancelled: &cancelled,
    };
    let result = completed(derive_password_proof(
        &mut provider,
        scope,
        || (scope, cancelled.get()),
        work,
        salt,
        RootCredentials::Master {
            passphrase,
            account_key,
        },
        &mut scratch,
    ));
    assert!(scratch.iter().all(|byte| *byte == 0));
    result?;
    Ok(0)
}

pub(super) fn encode_readback(reader: &mut Reader<'_>, output: &mut [u8]) -> TestResult<usize> {
    use zerokey_crypto_core::sdk::v1::{ReadbackPolicy, encode_readback_frame};
    let policy = if reader.flag()? {
        ReadbackPolicy::RecoveryWithLegacyGeneration
    } else {
        ReadbackPolicy::Exact
    };
    let mut ticket = || {
        let account = reader.text()?;
        OperationTicket::capture(
            VaultScope::Personal { account },
            reader.u64()?,
            reader.u64()?,
        )
    };
    let prepared = ticket()?;
    let current = ticket()?;
    let cancelled = reader.flag()?;
    let expected = reader.vault()?;
    let actual = reader.vault()?;
    Ok(encode_readback_frame(
        policy, prepared, current, cancelled, expected, actual, output,
    )?
    .len())
}

pub(super) fn open_grant(reader: &mut Reader<'_>) -> TestResult<usize> {
    use zerokey_crypto_core::sdk::v1::{GrantBinding, open_organization_grant};
    let retire = reader.u32()?;
    let account = reader.text()?;
    let tenant = reader.text()?;
    let vault = reader.text()?;
    let grant_generation = reader.u64()?;
    let wire = reader.text()?;
    if !reader.0.is_empty() {
        return Err(Error::InvalidEncoding);
    }
    let ticket = OperationTicket::capture(
        VaultScope::Organization {
            account: "account-1",
            tenant: "tenant-1",
            vault: "vault-1",
        },
        3,
        9,
    )?;
    let binding = GrantBinding {
        tenant,
        vault,
        recipient: "member-1",
        issuer: "member-2",
        vault_generation: 2,
        grant_generation,
    };
    let cancelled = Cell::new(retire == 2);
    let mut provider = Provider {
        cancelled: &cancelled,
        retire,
    };
    let mut scratch = [0; 2048];
    completed(open_organization_grant(
        &mut provider,
        ticket,
        || (ticket, cancelled.get()),
        account,
        binding,
        wire,
        &mut scratch,
    ))?;
    Ok(0)
}
