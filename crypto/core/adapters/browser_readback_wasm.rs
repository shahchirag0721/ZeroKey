//! Staged SDK binding for one synchronous, import-free call over a fixed arena.
//! Provider operations and secret material stay in the owning platform.
#![no_std]

use core::sync::atomic::{AtomicU8, Ordering::Relaxed};
use zerokey_crypto_core::readback_wire::{
    READBACK_ABI_VERSION, READBACK_FRAME_CAPACITY, ReadbackPhase, check_readback_frame,
};

static INPUT: [AtomicU8; READBACK_FRAME_CAPACITY] =
    [const { AtomicU8::new(0) }; READBACK_FRAME_CAPACITY];

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

#[unsafe(no_mangle)]
pub extern "C" fn readback_version() -> u32 {
    READBACK_ABI_VERSION
}

#[unsafe(no_mangle)]
pub extern "C" fn readback_input() -> usize {
    INPUT[0].as_ptr() as usize
}

#[unsafe(no_mangle)]
pub extern "C" fn readback_capacity() -> usize {
    READBACK_FRAME_CAPACITY
}

#[unsafe(no_mangle)]
pub extern "C" fn readback_check(length: usize, phase: u32) -> u32 {
    let mut frame = [0; READBACK_FRAME_CAPACITY];
    // Detach the request from the arena before parsing. Clear every slot even
    // if the caller supplies an invalid selector or leaves a partial packet.
    for (byte, slot) in frame.iter_mut().zip(&INPUT) {
        *byte = slot.swap(0, Relaxed);
    }
    let Ok(phase) = ReadbackPhase::from_wire(phase) else {
        return 0;
    };
    u32::from(
        frame
            .get(..length)
            .is_some_and(|bytes| check_readback_frame(bytes, phase).is_ok()),
    )
}
