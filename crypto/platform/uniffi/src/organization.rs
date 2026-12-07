//! Public Organization grant signature verification. The platform supplies
//! trusted expected bindings and keys independently of the signed record.
#![deny(unsafe_op_in_unsafe_fn)]

use std::sync::{Arc, Mutex};

use zerokey_crypto_core::{organization::MAX_GRANT_ENCODED_BYTES, sdk::v1::GrantBinding};
use zerokey_sdk_native::{NativeError, organization::verify_organization_grant_signature};

const ABI: u32 = 1;
const MAX_ID_BYTES: usize = 128;
const MAX_SPKI_BYTES: usize = 64;
const CAPACITY: usize = MAX_GRANT_ENCODED_BYTES + 4 * MAX_ID_BYTES + MAX_SPKI_BYTES + 2 * 8 + 6 * 4;

const ACCEPTED: u8 = 0;
const UNSUPPORTED: u8 = 1;
const INVALID: u8 = 2;
const TOO_LARGE: u8 = 4;
const UNAVAILABLE: u8 = 5;

#[derive(Debug, uniffi::Error)]
pub enum GrantFrameError {
    Empty,
    OverLimit,
    Allocation,
}

impl std::fmt::Display for GrantFrameError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(match self {
            Self::Empty => "Grant signature frame is empty",
            Self::OverLimit => "Grant signature frame exceeds the limit",
            Self::Allocation => "Grant signature frame allocation failed",
        })
    }
}

impl std::error::Error for GrantFrameError {}

#[uniffi::export]
pub fn grant_signature_abi_version() -> u32 {
    ABI
}

#[uniffi::export]
pub fn grant_signature_frame_capacity() -> u32 {
    CAPACITY as u32
}

/// Scalar ingress bounds and owns the allocation before a foreign caller can
/// copy the frame. The buffer contains public grant metadata only.
#[derive(uniffi::Object)]
pub struct OrganizationGrantSignature {
    length: usize,
    frame: Mutex<Vec<u8>>,
}

#[uniffi::export]
impl OrganizationGrantSignature {
    #[uniffi::constructor]
    pub fn new(length: u32) -> Result<Arc<Self>, GrantFrameError> {
        let length = length as usize;
        if length == 0 {
            return Err(GrantFrameError::Empty);
        }
        if length > CAPACITY {
            return Err(GrantFrameError::OverLimit);
        }
        let mut frame = Vec::new();
        frame
            .try_reserve_exact(length)
            .map_err(|_| GrantFrameError::Allocation)?;
        Ok(Arc::new(Self {
            length,
            frame: Mutex::new(frame),
        }))
    }

    pub fn append_word(&self, offset: u32, word: u64) -> u8 {
        let Ok(mut frame) = self.frame.lock() else {
            return UNAVAILABLE;
        };
        if offset as usize != frame.len() || frame.len() == self.length {
            return INVALID;
        }
        let bytes = word.to_le_bytes();
        let count = (self.length - frame.len()).min(bytes.len());
        if bytes[count..].iter().any(|byte| *byte != 0) {
            return INVALID;
        }
        frame.extend_from_slice(&bytes[..count]);
        ACCEPTED
    }

    pub fn verify(&self, abi: u32) -> u8 {
        if abi != ABI {
            return UNSUPPORTED;
        }
        let Ok(frame) = self.frame.lock() else {
            return UNAVAILABLE;
        };
        if frame.len() != self.length {
            return INVALID;
        }
        verify(&frame)
    }
}

struct Frame<'a>(&'a [u8]);

impl<'a> Frame<'a> {
    fn take(&mut self, size: usize) -> Option<&'a [u8]> {
        let (value, rest) = self.0.split_at_checked(size)?;
        self.0 = rest;
        Some(value)
    }

    fn field(&mut self, max: usize) -> Option<&'a [u8]> {
        let size = u32::from_le_bytes(self.take(4)?.try_into().ok()?) as usize;
        if size > max {
            return None;
        }
        self.take(size)
    }

    fn text(&mut self, max: usize) -> Option<&'a str> {
        std::str::from_utf8(self.field(max)?).ok()
    }

    fn number(&mut self) -> Option<u64> {
        Some(u64::from_le_bytes(self.take(8)?.try_into().ok()?))
    }
}

fn parse(bytes: &[u8]) -> Option<(GrantBinding<'_>, &[u8], &str)> {
    let mut frame = Frame(bytes);
    let expected = GrantBinding {
        tenant: frame.text(MAX_ID_BYTES)?,
        vault: frame.text(MAX_ID_BYTES)?,
        recipient: frame.text(MAX_ID_BYTES)?,
        issuer: frame.text(MAX_ID_BYTES)?,
        vault_generation: frame.number()?,
        grant_generation: frame.number()?,
    };
    let issuer_spki = frame.field(MAX_SPKI_BYTES)?;
    let wire = frame.text(MAX_GRANT_ENCODED_BYTES)?;
    frame.0.is_empty().then_some((expected, issuer_spki, wire))
}

fn verify(bytes: &[u8]) -> u8 {
    let Some((expected, issuer_spki, wire)) = parse(bytes) else {
        return INVALID;
    };
    let scratch_length = wire.len().div_ceil(4) * 3;
    let mut scratch = Vec::new();
    if scratch.try_reserve_exact(scratch_length).is_err() {
        return UNAVAILABLE;
    }
    scratch.resize(scratch_length, 0);
    match verify_organization_grant_signature(expected, wire, issuer_spki, &mut scratch) {
        Ok(()) => ACCEPTED,
        Err(NativeError::Allocation) => UNAVAILABLE,
        Err(_) => INVALID,
    }
}

/// Validate a public, encrypted grant's signature. The host supplies trusted
/// binding metadata and the issuer key. This operation grants no vault access.
///
/// # Safety
/// An admitted non-null frame must be readable and immutable for this call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zk_sdk_organization_grant_signature_v1(
    abi: u32,
    frame: *const u8,
    length: usize,
) -> u8 {
    if abi != ABI {
        return UNSUPPORTED;
    }
    if length > CAPACITY {
        return TOO_LARGE;
    }
    if length == 0 || frame.is_null() {
        return INVALID;
    }
    verify(unsafe { std::slice::from_raw_parts(frame, length) })
}
