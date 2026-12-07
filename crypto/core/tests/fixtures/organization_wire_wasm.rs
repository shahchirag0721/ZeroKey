//! Single-threaded conformance harness for public synthetic wire fixtures.
#![no_std]

use core::sync::atomic::{AtomicU8, AtomicUsize, Ordering};
use zerokey_crypto_core::organization::{
    EnvelopeWireEncoding, SignatureDomain, decode_envelope, decode_historical_envelope,
};
use zerokey_crypto_core::resource::ContractError;

const INPUT_LIMIT: usize = 1024 * 1024;
const OUTPUT_LIMIT: usize = INPUT_LIMIT / 4 * 3;
static INPUT: [AtomicU8; INPUT_LIMIT] = [const { AtomicU8::new(0) }; INPUT_LIMIT];
static OUTPUT: [AtomicU8; OUTPUT_LIMIT] = [const { AtomicU8::new(0) }; OUTPUT_LIMIT];
static PREVIOUS_LEN: AtomicUsize = AtomicUsize::new(0);

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

#[unsafe(no_mangle)]
pub extern "C" fn test_wire_input() -> usize {
    INPUT[0].as_ptr() as usize
}

#[unsafe(no_mangle)]
pub extern "C" fn test_wire_output() -> usize {
    OUTPUT[0].as_ptr() as usize
}

#[unsafe(no_mangle)]
pub extern "C" fn test_wire_decode(
    domain: u32,
    encoding: u32,
    length: usize,
    capacity: usize,
) -> i32 {
    let previous = PREVIOUS_LEN.swap(0, Ordering::Relaxed);
    for slot in &OUTPUT[..previous] {
        slot.store(0, Ordering::Relaxed);
    }
    if length > INPUT_LIMIT {
        for byte in &INPUT {
            byte.store(0, Ordering::Relaxed);
        }
        return -6;
    }
    let mut input = [0; INPUT_LIMIT];
    for (copy, byte) in input.iter_mut().zip(&INPUT[..length]) {
        *copy = byte.swap(0, Ordering::Relaxed);
    }
    let domain = match domain {
        0 => SignatureDomain::Item,
        1 => SignatureDomain::Grant,
        _ => return -1,
    };
    let mut output = [0; OUTPUT_LIMIT];
    let buffer = &mut output[..capacity.min(OUTPUT_LIMIT)];
    let result = core::str::from_utf8(&input[..length])
        .map_err(|_| ContractError::InvalidEncoding)
        .and_then(|text| match encoding {
            0 => decode_envelope(domain, EnvelopeWireEncoding::BrowserCanonical, text, buffer),
            1 => decode_envelope(domain, EnvelopeWireEncoding::HistoricalServer, text, buffer),
            2 => decode_historical_envelope(domain, text, INPUT_LIMIT, buffer),
            _ => Err(ContractError::UnsupportedFormat),
        });
    match result {
        Ok(decoded) => {
            let bytes = decoded.text.as_bytes();
            for (byte, slot) in bytes.iter().zip(&OUTPUT) {
                slot.store(*byte, Ordering::Relaxed);
            }
            PREVIOUS_LEN.store(bytes.len(), Ordering::Relaxed);
            bytes.len() as i32
        }
        Err(ContractError::InputLimit) => -6,
        Err(ContractError::OutputLimit) => -7,
        Err(ContractError::UnsupportedFormat) => -1,
        Err(_) => -2,
    }
}
