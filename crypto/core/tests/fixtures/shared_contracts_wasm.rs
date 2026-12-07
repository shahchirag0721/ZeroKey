//! Single-instance synthetic test bridge. The host copies one packed request
//! into exported linear memory. No application buffers are used by this fixture.
#![no_std]

use core::sync::atomic::{AtomicU8, AtomicUsize, Ordering};
use zerokey_crypto_core::{
    InputLengths, ProviderCapabilities,
    backup::BackupV1Metadata,
    credentials::{
        format_account_key, is_generated_recovery_key, normalize_account_key,
        normalize_recovery_key,
    },
    envelope::{PersonalItemEnvelope, RootWrapMetadata, WrapPurpose, WrappedKey},
    migration::{VaultProfileMetadata, next_revision},
    organization::{SignatureDomain, SignatureValue, write_signing_text},
    policy::ArgonWorkFactors,
    provider::{BrowserProviderState, BrowserRoute, OpenPgpRequest},
    resource::{ContractError as Error, admit_browser_queue},
};

const CAPACITY: usize = 4096;
static IO: [AtomicU8; CAPACITY * 2] = [const { AtomicU8::new(0) }; CAPACITY * 2];
static LAST_REPLY: AtomicUsize = AtomicUsize::new(0);
#[cfg(cross_platform_conformance)]
const ENVELOPE_CAPACITY: usize = 128 * 1024;
#[cfg(cross_platform_conformance)]
static ENVELOPE_OUTPUT: [AtomicU8; ENVELOPE_CAPACITY] =
    [const { AtomicU8::new(0) }; ENVELOPE_CAPACITY];
#[cfg(cross_platform_conformance)]
static ENVELOPE_REPLY_LEN: AtomicUsize = AtomicUsize::new(0);

#[cfg(advanced_conformance)]
#[path = "shared_contracts_advanced.rs"]
mod advanced;
#[cfg(sdk_workflows)]
#[path = "sdk_workflow_wasm.rs"]
mod sdk_workflow;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

// Export names are unique to this standalone test module.
#[unsafe(no_mangle)]
pub extern "C" fn zerokey_test_shared_memory() -> usize {
    IO[0].as_ptr() as usize
}

#[unsafe(no_mangle)]
pub extern "C" fn zerokey_test_shared_run(command: u32, len: usize) -> i32 {
    let mut output = [0; CAPACITY];
    let result = run_fixture(command, len, &mut output);
    publish_reply(&IO[CAPACITY..], &LAST_REPLY, &output[..result.unwrap_or(0)]);
    result.map_or_else(status, |count| count as i32)
}

#[cfg(cross_platform_conformance)]
#[unsafe(no_mangle)]
pub extern "C" fn zerokey_test_envelope_output() -> usize {
    ENVELOPE_OUTPUT[0].as_ptr() as usize
}

#[cfg(cross_platform_conformance)]
#[unsafe(no_mangle)]
pub extern "C" fn zerokey_test_envelope_run(len: usize, capacity: usize) -> i32 {
    let mut output = [0; ENVELOPE_CAPACITY];
    let result = run_fixture(19, len, &mut output[..capacity.min(ENVELOPE_CAPACITY)]);
    publish_reply(
        &ENVELOPE_OUTPUT,
        &ENVELOPE_REPLY_LEN,
        &output[..result.unwrap_or(0)],
    );
    result.map_or_else(status, |count| count as i32)
}

fn run_fixture(command: u32, len: usize, output: &mut [u8]) -> TestResult<usize> {
    if len > CAPACITY {
        for location in &IO[..CAPACITY] {
            location.store(0, Ordering::Relaxed);
        }
        return Err(Error::InputLimit);
    }
    let mut input = [0; CAPACITY];
    for (byte, location) in input[..len].iter_mut().zip(&IO[..len]) {
        *byte = location.swap(0, Ordering::Relaxed);
    }
    let mut reader = Reader(&input[..len]);
    let result = evaluate(command, &mut reader, output).and_then(|written| {
        if reader.0.is_empty() {
            Ok(written)
        } else {
            Err(Error::InvalidEncoding)
        }
    });
    input[..len].fill(0);
    result
}

fn publish_reply(destination: &[AtomicU8], length: &AtomicUsize, bytes: &[u8]) {
    let previous = length.swap(bytes.len(), Ordering::Relaxed);
    for (index, location) in destination[..bytes.len().max(previous)].iter().enumerate() {
        location.store(bytes.get(index).copied().unwrap_or(0), Ordering::Relaxed);
    }
}

fn status(error: Error) -> i32 {
    match error {
        Error::UnsupportedFormat => -1,
        Error::InvalidEncoding => -2,
        Error::InvalidProfile => -3,
        Error::ScopeMismatch => -4,
        Error::RevisionConflict => -5,
        Error::InputLimit => -6,
        Error::OutputLimit => -7,
        Error::QueueFull => -8,
        Error::Cancelled => -9,
    }
}

type TestResult<T> = Result<T, Error>;
struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn bytes(&mut self, len: usize) -> TestResult<&'a [u8]> {
        let (bytes, remaining) = self.0.split_at_checked(len).ok_or(Error::InvalidEncoding)?;
        self.0 = remaining;
        Ok(bytes)
    }

    fn u32(&mut self) -> TestResult<u32> {
        Ok(u32::from_le_bytes(
            self.bytes(4)?
                .try_into()
                .map_err(|_| Error::InvalidEncoding)?,
        ))
    }

    fn u64(&mut self) -> TestResult<u64> {
        Ok(u64::from_le_bytes(
            self.bytes(8)?
                .try_into()
                .map_err(|_| Error::InvalidEncoding)?,
        ))
    }

    fn flag(&mut self) -> TestResult<bool> {
        match self.u32()? {
            0 => Ok(false),
            1 => Ok(true),
            _ => Err(Error::InvalidEncoding),
        }
    }

    fn text(&mut self) -> TestResult<&'a str> {
        let length = self.u32()? as usize;
        core::str::from_utf8(self.bytes(length)?).map_err(|_| Error::InvalidEncoding)
    }

    fn work(&mut self) -> TestResult<ArgonWorkFactors> {
        Ok(ArgonWorkFactors {
            memory_kib: self.u32()?,
            iterations: self.u32()?,
            parallelism: self.u32()?,
        })
    }

    fn signature_domain(&mut self) -> TestResult<SignatureDomain> {
        match self.u32()? {
            0 => Ok(SignatureDomain::Item),
            1 => Ok(SignatureDomain::Grant),
            2 => Ok(SignatureDomain::MemberKey),
            _ => Err(Error::UnsupportedFormat),
        }
    }

    fn backup(&mut self) -> TestResult<BackupV1Metadata<'a>> {
        Ok(BackupV1Metadata {
            format: self.text()?,
            version: self.u32()?,
            algorithm: self.text()?,
            kdf: self.text()?,
            work: self.work()?,
            salt: self.text()?,
            nonce: self.text()?,
            ciphertext: self.text()?,
        })
    }

    fn purpose(&mut self) -> TestResult<WrapPurpose> {
        match self.u32()? {
            0 => Ok(WrapPurpose::Master),
            1 => Ok(WrapPurpose::Recovery),
            _ => Err(Error::UnsupportedFormat),
        }
    }

    fn wrap(&mut self) -> TestResult<WrappedKey<'a>> {
        Ok(WrappedKey {
            ciphertext: self.text()?,
            nonce: self.text()?,
        })
    }

    fn root(&mut self) -> TestResult<RootWrapMetadata<'a>> {
        Ok(RootWrapMetadata {
            version: self.u32()?,
            purpose: self.purpose()?,
            algorithm: self.text()?,
            salt: self.text()?,
            work: self.work()?,
            generation: self.u64()?,
        })
    }

    fn optional<T>(
        &mut self,
        decode: impl FnOnce(&mut Self) -> TestResult<T>,
    ) -> TestResult<Option<T>> {
        if self.flag()? {
            decode(self).map(Some)
        } else {
            Ok(None)
        }
    }

    fn vault(&mut self) -> TestResult<VaultProfileMetadata<'a>> {
        Ok(VaultProfileMetadata {
            algorithm: self.text()?,
            salt: self.text()?,
            work: self.work()?,
            revision: self.u64()?,
            root_generation: self.optional(Reader::u64)?,
            master: self.wrap()?,
            recovery: self.wrap()?,
            master_profile: self.optional(Reader::root)?,
            recovery_profile: self.optional(Reader::root)?,
        })
    }
}

fn reply(output: &mut [u8], bytes: &[u8]) -> TestResult<usize> {
    output
        .get_mut(..bytes.len())
        .ok_or(Error::OutputLimit)?
        .copy_from_slice(bytes);
    Ok(bytes.len())
}

fn signature(reader: &mut Reader<'_>, output: &mut [u8]) -> TestResult<usize> {
    let domain = reader.signature_domain()?;
    let bound = reader.u32()? as usize;
    let key = reader.text()?;
    let second = reader.text()?;
    let text = reader.text()?;
    let number = reader.u64()? as i64;
    let nested = [
        ("read", SignatureValue::Boolean(true)),
        ("label", SignatureValue::Text(text)),
    ];
    let array = [
        SignatureValue::Integer(number),
        SignatureValue::Null,
        SignatureValue::Object(&nested),
    ];
    let fields = [
        (second, SignatureValue::Array(&array)),
        (key, SignatureValue::Text(text)),
    ];
    let bound = bound.min(output.len());
    write_signing_text(
        domain,
        SignatureValue::Object(&fields),
        &mut output[..bound],
    )
    .map(str::len)
}

fn with_nested_signature(
    depth: u32,
    write: &mut dyn FnMut(SignatureValue<'_>) -> TestResult<usize>,
) -> TestResult<usize> {
    if depth == 0 {
        return write(SignatureValue::Null);
    }
    with_nested_signature(depth - 1, &mut |child| {
        write(SignatureValue::Array(&[child]))
    })
}

fn signature_limit(reader: &mut Reader<'_>, output: &mut [u8]) -> TestResult<usize> {
    let kind = reader.u32()?;
    let count = reader.u32()?;
    let mut write = |value: SignatureValue<'_>| {
        write_signing_text(SignatureDomain::Item, value, output).map(str::len)
    };
    match kind {
        0 if count <= 32 => with_nested_signature(count, &mut write),
        1 if count <= 65 => write(SignatureValue::Object(
            &[("duplicate", SignatureValue::Null); 65][..count as usize],
        )),
        2 if count == 2048 => write(SignatureValue::Array(&[SignatureValue::Null; 2048])),
        3 => {
            let bytes = [0; 65537];
            let text = core::str::from_utf8(bytes.get(..count as usize).ok_or(Error::InputLimit)?)
                .map_err(|_| Error::InvalidEncoding)?;
            write(SignatureValue::Text(text))
        }
        _ => Err(Error::InputLimit),
    }
}

fn evaluate(command: u32, reader: &mut Reader<'_>, output: &mut [u8]) -> TestResult<usize> {
    match command {
        1 if reader.work()?.browser_supported() => Ok(0),
        1 => Err(Error::InvalidProfile),
        2 => {
            let root = reader.root()?;
            let root = root.validate(reader.purpose()?, reader.flag()?)?;
            reply(output, root.salt.as_bytes())
        }
        3 => {
            let envelope = PersonalItemEnvelope {
                version: reader.u32()?,
                wrap: reader.wrap()?,
            }
            .validate(reader.flag()?)?;
            reply(output, envelope.wrap.nonce.as_bytes())
        }
        4 => {
            let cap = reader.u32()? as usize;
            let mut canonical = [0; 32];
            let mut formatted = [0; 38];
            let value = normalize_account_key(reader.text()?, &mut canonical, cap)?;
            let display = format_account_key(value, &mut formatted)?;
            output[..32].copy_from_slice(value.as_bytes());
            output[32..70].copy_from_slice(display.as_bytes());
            canonical.fill(0);
            formatted.fill(0);
            Ok(70)
        }
        5 => {
            let cap = reader.u32()? as usize;
            let mut bytes = [0; 27];
            let value = normalize_recovery_key(reader.text()?, &mut bytes, cap)?;
            output[0] = u8::from(is_generated_recovery_key(value));
            let result = reply(&mut output[1..], value.as_bytes());
            bytes.fill(0);
            result.map(|len| len + 1)
        }
        6 => signature(reader, output),
        7 => {
            let cap = reader.u32()? as usize;
            let metadata = reader.backup()?;
            reply(output, &(metadata.validate(cap)? as u32).to_le_bytes())
        }
        8 => {
            let legacy = reader.flag()?;
            let expected = reader.vault()?;
            let actual = reader.vault()?;
            reply(
                output,
                &[u8::from(expected.matches_readback(actual, legacy))],
            )
        }
        9 => {
            let state = match reader.u32()? {
                0 => BrowserProviderState::VerifiedReady,
                1 => BrowserProviderState::Unavailable,
                2 => BrowserProviderState::FatalIntegrityFailure,
                3 => BrowserProviderState::DispatchedFailure,
                _ => return Err(Error::InvalidEncoding),
            };
            let request = OpenPgpRequest {
                work: reader.work()?,
                password_bytes: reader.u32()? as usize,
                salt_bytes: reader.u32()? as usize,
                optional_secret_bytes: reader.u32()? as usize,
                output_bytes: reader.u32()? as usize,
                context: reader.optional(Reader::text)?,
            };
            let route = match request.route(state) {
                BrowserRoute::OpenPgp => 0,
                BrowserRoute::NobleCompatibility => 1,
                BrowserRoute::Stop => 2,
            };
            reply(output, &[route])
        }
        10 => {
            admit_browser_queue(reader.u32()? as usize, reader.flag()?, reader.flag()?)?;
            Ok(0)
        }
        11 => reply(output, &next_revision(reader.u64()?)?.to_le_bytes()),
        12 => signature_limit(reader, output),
        13 => {
            let capabilities = ProviderCapabilities {
                max_associated_data_bytes: reader.u32()? as usize,
            };
            let lengths = InputLengths {
                password: reader.u32()? as usize,
                salt: reader.u32()? as usize,
                secret: reader.u32()? as usize,
                associated_data: reader.u32()? as usize,
            };
            capabilities
                .admit(lengths)
                .map_err(|_| Error::InvalidEncoding)?;
            Ok(0)
        }
        #[cfg(advanced_conformance)]
        14..=18 => advanced::evaluate(command, reader, output),
        #[cfg(cross_platform_conformance)]
        19..=20 => advanced::evaluate(command, reader, output),
        #[cfg(sdk_workflows)]
        21 => sdk_workflow::evaluate(reader),
        #[cfg(sdk_workflows)]
        22 => sdk_workflow::mobile_status(reader, output),
        #[cfg(sdk_workflows)]
        23 => sdk_workflow::open_artifact(reader),
        #[cfg(sdk_workflows)]
        24 => sdk_workflow::check_password_proof(reader),
        #[cfg(sdk_workflows)]
        25 => sdk_workflow::encode_readback(reader, output),
        #[cfg(sdk_workflows)]
        26 => sdk_workflow::open_grant(reader),
        _ => Err(Error::UnsupportedFormat),
    }
}
