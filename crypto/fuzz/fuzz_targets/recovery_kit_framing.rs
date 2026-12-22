#![no_main]

libfuzzer_sys::fuzz_target!(|data: &[u8]| zerokey_parser_fuzz::check_recovery_kit(data));
