//! Isolated test ABI for deterministic synthetic inputs. No pointers or data
//! from application state cross this boundary.

#![no_std]

use zerokey_crypto_core::recovery_kit::{
    RecoveryKitV1Frame, RecoveryKitV1Header, V1_CONTAINER_LEN, V1_HEADER_LEN,
};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

#[unsafe(no_mangle)]
pub extern "C" fn zerokey_test_recovery_kit_v1_frame_byte(
    container_len: u32,
    mutated_offset: u32,
    value: u32,
    read_offset: u32,
) -> u32 {
    let mut raw = [0; V1_CONTAINER_LEN];
    raw[..V1_HEADER_LEN].copy_from_slice(b"ZKRECKIT\x01\x01abcdefghijklmnop123456789ABC");
    let Some(container) = raw.get_mut(..container_len as usize) else {
        return 256;
    };
    if let Some(byte) = container.get_mut(mutated_offset as usize) {
        *byte = value as u8;
    }
    let Ok(frame) = RecoveryKitV1Frame::parse(container) else {
        return 256;
    };
    let offset = read_offset as usize;
    let byte = if offset < V1_HEADER_LEN {
        frame.header().header_bytes().get(offset)
    } else {
        frame.ciphertext_and_tag().get(offset - V1_HEADER_LEN)
    };
    byte.copied().map_or(256, u32::from)
}

// This unique export is linked only into the standalone conformance artifact.
#[unsafe(no_mangle)]
pub extern "C" fn zerokey_test_recovery_kit_v1_header_byte(
    container_len: u32,
    header_len: u32,
    mutated_offset: u32,
    value: u32,
    read_offset: u32,
) -> u32 {
    let mut header = *b"ZKRECKIT\x01\x01abcdefghijklmnop123456789ABC\x00";
    if let Some(byte) = header.get_mut(mutated_offset as usize) {
        *byte = value as u8;
    }
    let Some(header) = header.get(..header_len as usize) else {
        return 256;
    };
    let Ok(frame) = RecoveryKitV1Header::parse(header, container_len as usize) else {
        return 256;
    };
    match read_offset as usize {
        index if index < V1_HEADER_LEN => u32::from(frame.header_bytes()[index]),
        index if (V1_HEADER_LEN..V1_HEADER_LEN + 16).contains(&index) => {
            u32::from(frame.salt()[index - V1_HEADER_LEN])
        }
        index if (V1_HEADER_LEN + 16..V1_HEADER_LEN + 28).contains(&index) => {
            u32::from(frame.nonce()[index - V1_HEADER_LEN - 16])
        }
        _ => 256,
    }
}
