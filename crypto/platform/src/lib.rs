//! C ABI for clients which need SDK readback validation without a Rust
//! dependency. The typed SDK remains the native Rust API.
#![cfg_attr(target_arch = "wasm32", no_std)]
#![deny(unsafe_op_in_unsafe_fn)]

pub use zerokey_crypto_core::sdk::mobile_readback::{Status, check};
use zerokey_crypto_core::sdk::v1::ReadbackPhase;
pub use zerokey_crypto_core::sdk::v1::{READBACK_ABI_VERSION, READBACK_FRAME_CAPACITY};

/// Bounded ingress for generated bindings. Scalar arguments avoid lifting a
/// foreign array into a Rust allocation before the size can be checked.
pub struct ReadbackFrame {
    bytes: [u8; READBACK_FRAME_CAPACITY],
    length: usize,
    written: usize,
}

impl ReadbackFrame {
    pub fn new(length: usize) -> Result<Self, Status> {
        if length == 0 {
            return Err(Status::Invalid);
        }
        if length > READBACK_FRAME_CAPACITY {
            return Err(Status::OverLimit);
        }
        Ok(Self {
            bytes: [0; READBACK_FRAME_CAPACITY],
            length,
            written: 0,
        })
    }

    /// Append exactly one little-endian word, or its low bytes at the end.
    /// Reject nonzero padding, duplicate writes and writes after completion.
    pub fn append_word(&mut self, offset: usize, word: u64) -> Status {
        if offset != self.written || offset == self.length {
            return Status::Invalid;
        }
        let bytes = word.to_le_bytes();
        let count = (self.length - offset).min(bytes.len());
        if bytes[count..].iter().any(|byte| *byte != 0) {
            return Status::Invalid;
        }
        self.bytes[offset..offset + count].copy_from_slice(&bytes[..count]);
        self.written += count;
        Status::Accepted
    }

    pub fn check(&self, abi_version: u32, phase: u8) -> Status {
        if self.written != self.length {
            return Status::Invalid;
        }
        check(abi_version, phase, &self.bytes[..self.length])
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn zk_sdk_readback_version() -> u32 {
    READBACK_ABI_VERSION
}

#[unsafe(no_mangle)]
pub extern "C" fn zk_sdk_readback_capacity() -> usize {
    READBACK_FRAME_CAPACITY
}

/// Checks a borrowed encrypted-metadata frame synchronously. No output
/// pointers, persistent handles, provider trust or ownership cross the ABI.
///
/// # Safety
///
/// For a non-null pointer with an admitted, nonzero length, the caller must
/// provide that many initialized readable bytes in a single live allocation.
/// The bytes must stay immutable for this call. Rust cannot validate a foreign
/// pointer's provenance or liveness.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn zk_sdk_readback_check(
    abi_version: u32,
    phase: u8,
    frame: *const u8,
    length: usize,
) -> u8 {
    if abi_version != READBACK_ABI_VERSION || ReadbackPhase::from_wire(u32::from(phase)).is_err() {
        return Status::Unsupported as u8;
    }
    if length > READBACK_FRAME_CAPACITY {
        return Status::OverLimit as u8;
    }
    if length == 0 || frame.is_null() {
        return Status::Invalid as u8;
    }
    // The size is small enough for a slice. The foreign caller supplies
    // validity and a stable immutable borrow for the entire call.
    let frame = unsafe { core::slice::from_raw_parts(frame, length) };
    check(abi_version, phase, frame) as u8
}
