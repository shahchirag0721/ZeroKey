//! Isolated portable adapter backed by the verified ryu-js release. Only
//! finite nonzero numbers reach this function from the core signing writer.

use core::fmt::{self, Write};

pub fn write_finite(value: f64, output: &mut dyn Write) -> fmt::Result {
    if !value.is_finite() {
        return Err(fmt::Error);
    }
    output.write_str(ryu_js::Buffer::new().format_finite(value))
}
