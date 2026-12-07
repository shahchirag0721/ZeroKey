#![no_std]

mod readback;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

#[unsafe(no_mangle)]
pub extern "C" fn run_readback_consumer() -> u32 {
    readback::exercise()
}
