//! Isolated browser adapter for public profile metadata. No host imports or
//! secret inputs. The reusable table is owned by a single synchronous caller.
#![no_std]

use core::sync::atomic::{AtomicU32, Ordering};
use zerokey_crypto_core::policy::ArgonWorkFactors;

const BATCH_ROWS: usize = 256;
const FIELDS: usize = 3;
static TABLE: [AtomicU32; BATCH_ROWS * FIELDS] = [const { AtomicU32::new(0) }; BATCH_ROWS * FIELDS];

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

// These export names are owned exclusively by the standalone adapter artifact.
#[unsafe(no_mangle)]
pub extern "C" fn validate_profile(memory_kib: u32, iterations: u32, parallelism: u32) -> u32 {
    u32::from(
        ArgonWorkFactors {
            memory_kib,
            iterations,
            parallelism,
        }
        .browser_supported(),
    )
}

#[unsafe(no_mangle)]
pub extern "C" fn profile_table() -> usize {
    TABLE[0].as_ptr() as usize
}

#[unsafe(no_mangle)]
pub extern "C" fn profile_table_capacity() -> usize {
    BATCH_ROWS
}

/// The first cell in each row is replaced with that row's boolean result.
/// Other cells are cleared before return. The caller consumes the result
/// before reusing the table.
#[unsafe(no_mangle)]
pub extern "C" fn validate_profile_batch(count: usize) -> i32 {
    if count > BATCH_ROWS {
        return -1;
    }
    for row in TABLE[..count * FIELDS].chunks_exact(FIELDS) {
        let memory = row[0].load(Ordering::Relaxed);
        let iterations = row[1].swap(0, Ordering::Relaxed);
        let lanes = row[2].swap(0, Ordering::Relaxed);
        row[0].store(
            validate_profile(memory, iterations, lanes),
            Ordering::Relaxed,
        );
    }
    0
}
