//! Opt-in Kotlin and Swift façade. The host keeps all credentials and key
//! handles local and supplies only the encrypted v1 readback frame.

use std::{
    fmt,
    sync::{Arc, Mutex},
};
use zerokey_sdk_platform::{READBACK_ABI_VERSION, READBACK_FRAME_CAPACITY, ReadbackFrame, Status};

#[cfg(feature = "organization")]
mod organization;

uniffi::setup_scaffolding!();

#[derive(Debug, uniffi::Error)]
pub enum FrameAdmissionError {
    Empty,
    OverLimit,
}

impl fmt::Display for FrameAdmissionError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Empty => "Readback frame is empty",
            Self::OverLimit => "Readback frame exceeds the SDK limit",
        })
    }
}

impl std::error::Error for FrameAdmissionError {}

#[uniffi::export]
pub fn readback_abi_version() -> u32 {
    READBACK_ABI_VERSION
}

#[uniffi::export]
pub fn readback_frame_capacity() -> u32 {
    READBACK_FRAME_CAPACITY as u32
}

#[derive(uniffi::Object)]
pub struct MobileReadback {
    frame: Mutex<ReadbackFrame>,
}

#[uniffi::export]
impl MobileReadback {
    #[uniffi::constructor]
    pub fn new(length: u32) -> Result<Arc<Self>, FrameAdmissionError> {
        let frame = ReadbackFrame::new(length as usize).map_err(|status| match status {
            Status::OverLimit => FrameAdmissionError::OverLimit,
            _ => FrameAdmissionError::Empty,
        })?;
        Ok(Arc::new(Self {
            frame: Mutex::new(frame),
        }))
    }

    pub fn append_word(&self, offset: u32, word: u64) -> u8 {
        self.frame.lock().map_or(Status::Invalid, |mut frame| {
            frame.append_word(offset as usize, word)
        }) as u8
    }

    pub fn check(&self, abi_version: u32, phase: u8) -> u8 {
        self.frame
            .lock()
            .map_or(Status::Invalid, |frame| frame.check(abi_version, phase)) as u8
    }
}
