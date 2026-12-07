use std::sync::Mutex;

use zeroize::{Zeroize, Zeroizing};
use zerokey_crypto_core::{
    Argon2idProfile, Argon2idProvider, InputLengths, KdfError, KdfInput, MAX_OUTPUT_BYTES,
    MAX_PASSWORD_BYTES, MAX_SALT_BYTES, MAX_SECRET_BYTES,
};

#[cfg(any(
    all(feature = "rustcrypto", feature = "verus"),
    not(any(feature = "rustcrypto", feature = "verus")),
))]
compile_error!("Build the browser candidate with exactly one Argon2id provider.");

mod providers;
use providers::SelectedProvider;

const DATA_STORAGE_BYTES: usize = 64;
const SALT_START: usize = MAX_PASSWORD_BYTES;
const DATA_START: usize = SALT_START + MAX_SALT_BYTES;
const SECRET_START: usize = DATA_START + DATA_STORAGE_BYTES;
const OUTPUT_START: usize = SECRET_START + MAX_SECRET_BYTES;
const EXCHANGE_LEN: usize = OUTPUT_START + MAX_OUTPUT_BYTES;

static EXCHANGE: Mutex<[u8; EXCHANGE_LEN]> = Mutex::new([0; EXCHANGE_LEN]);

/// The worker owns the unshared WASM memory and clears the output after copying it.
#[unsafe(no_mangle)]
pub extern "C" fn zk_argon2_buffer() -> *mut u8 {
    EXCHANGE
        .lock()
        .map_or(std::ptr::null_mut(), |mut buffer| buffer.as_mut_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn zk_argon2_ad_capacity() -> usize {
    SelectedProvider::CAPABILITIES.max_associated_data_bytes
}

#[unsafe(no_mangle)]
pub extern "C" fn zk_argon2id_v19(
    version: u32,
    memory_kib: u32,
    passes: u32,
    lanes: u32,
    password_len: usize,
    salt_len: usize,
    data_len: usize,
    secret_len: usize,
    output_len: usize,
) -> u32 {
    let Ok(mut exchange) = EXCHANGE.lock() else {
        return status(KdfError::ProviderFailure);
    };
    let mut output = Zeroizing::new([0; MAX_OUTPUT_BYTES]);
    let result =
        Argon2idProfile::for_browser_candidate(version, memory_kib, passes, lanes, output_len)
            .and_then(|profile| {
                SelectedProvider::CAPABILITIES.admit(InputLengths {
                    password: password_len,
                    salt: salt_len,
                    associated_data: data_len,
                    secret: secret_len,
                })?;
                // Provider capability cannot grant access beyond this exchange segment.
                if data_len > DATA_STORAGE_BYTES {
                    return Err(KdfError::UnsupportedInput);
                }
                let input = KdfInput {
                    password: &exchange[..password_len],
                    salt: &exchange[SALT_START..SALT_START + salt_len],
                    associated_data: &exchange[DATA_START..DATA_START + data_len],
                    secret: &exchange[SECRET_START..SECRET_START + secret_len],
                };
                SelectedProvider::derive(profile, input, &mut output[..profile.output_bytes()])
            });
    exchange.zeroize();
    match result {
        Ok(()) => {
            exchange[OUTPUT_START..OUTPUT_START + output_len]
                .copy_from_slice(&output[..output_len]);
            0
        }
        Err(error) => status(error),
    }
}

fn status(error: KdfError) -> u32 {
    match error {
        KdfError::UnsupportedVersion | KdfError::InvalidProfile | KdfError::UnsupportedInput => 1,
        KdfError::MemoryUnavailable => 2,
        KdfError::ProviderFailure => 3,
    }
}
