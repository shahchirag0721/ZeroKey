#![no_std]
#![forbid(unsafe_code)]

pub mod backup;
mod base64;
pub mod credentials;
pub mod envelope;
#[rustfmt::skip]
pub mod generated_policy_v1;
pub mod migration;
pub mod operation;
pub mod organization;
pub mod policy;
pub mod provider;
pub mod readback_wire;
pub mod recovery_kit;
pub mod resource;
pub mod sdk;
mod text;

pub use generated_policy_v1::{ARGON2ID_VERSION, MAX_BROWSER_MEMORY_KIB};
pub const MAX_PASSWORD_BYTES: usize = 8192;
pub const MAX_SALT_BYTES: usize = 512;
pub const MAX_SECRET_BYTES: usize = 64;
pub const MAX_OUTPUT_BYTES: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KdfError {
    UnsupportedVersion,
    InvalidProfile,
    UnsupportedInput,
    MemoryUnavailable,
    ProviderFailure,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Argon2idProfile {
    memory_kib: u32,
    passes: u32,
    lanes: u32,
    output_bytes: usize,
}

impl Argon2idProfile {
    pub fn for_browser_candidate(
        version: u32,
        memory_kib: u32,
        passes: u32,
        lanes: u32,
        output_bytes: usize,
    ) -> Result<Self, KdfError> {
        if version != ARGON2ID_VERSION {
            return Err(KdfError::UnsupportedVersion);
        }
        if !(policy::ArgonWorkFactors {
            memory_kib,
            iterations: passes,
            parallelism: lanes,
        })
        .browser_supported()
            || !(4..=MAX_OUTPUT_BYTES).contains(&output_bytes)
        {
            return Err(KdfError::InvalidProfile);
        }
        Ok(Self {
            memory_kib,
            passes,
            lanes,
            output_bytes,
        })
    }

    pub const fn memory_kib(self) -> u32 {
        self.memory_kib
    }
    pub const fn passes(self) -> u32 {
        self.passes
    }
    pub const fn lanes(self) -> u32 {
        self.lanes
    }
    pub const fn output_bytes(self) -> usize {
        self.output_bytes
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InputLengths {
    pub password: usize,
    pub salt: usize,
    pub secret: usize,
    pub associated_data: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProviderCapabilities {
    pub max_associated_data_bytes: usize,
}

impl ProviderCapabilities {
    pub fn admit(self, lengths: InputLengths) -> Result<(), KdfError> {
        if lengths.password > MAX_PASSWORD_BYTES
            || !(8..=MAX_SALT_BYTES).contains(&lengths.salt)
            || lengths.secret > MAX_SECRET_BYTES
            || lengths.associated_data > self.max_associated_data_bytes
        {
            return Err(KdfError::UnsupportedInput);
        }
        Ok(())
    }
}

pub struct KdfInput<'a> {
    pub password: &'a [u8],
    pub salt: &'a [u8],
    pub secret: &'a [u8],
    pub associated_data: &'a [u8],
}

pub trait Argon2idProvider {
    const CAPABILITIES: ProviderCapabilities;

    fn derive(
        profile: Argon2idProfile,
        input: KdfInput<'_>,
        output: &mut [u8],
    ) -> Result<(), KdfError>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profile_preserves_non_aligned_memory() {
        let profile = Argon2idProfile::for_browser_candidate(ARGON2ID_VERSION, 8193, 2, 2, 48)
            .expect("historical profile is valid");
        assert_eq!(
            (
                profile.memory_kib(),
                profile.passes(),
                profile.lanes(),
                profile.output_bytes()
            ),
            (8193, 2, 2, 48)
        );
    }

    #[test]
    fn admission_rejects_version_and_resource_mismatches() {
        let test = Argon2idProfile::for_browser_candidate;
        assert_eq!(test(0x10, 32, 3, 4, 32), Err(KdfError::UnsupportedVersion));
        assert_eq!(
            test(0x13, MAX_BROWSER_MEMORY_KIB + 1, 3, 1, 32),
            Err(KdfError::InvalidProfile)
        );
        assert_eq!(
            test(0x13, 32, 3, u32::MAX, 32),
            Err(KdfError::InvalidProfile)
        );
        assert_eq!(test(0x13, 15, 3, 2, 32), Err(KdfError::InvalidProfile));
    }

    #[test]
    fn provider_associated_data_limit_is_independent_of_argon2_version() {
        let lengths = InputLengths {
            password: 24,
            salt: 16,
            secret: 0,
            associated_data: 33,
        };
        assert_eq!(
            ProviderCapabilities {
                max_associated_data_bytes: 32
            }
            .admit(lengths),
            Err(KdfError::UnsupportedInput)
        );
        assert_eq!(
            ProviderCapabilities {
                max_associated_data_bytes: 64
            }
            .admit(lengths),
            Ok(())
        );
    }
}
