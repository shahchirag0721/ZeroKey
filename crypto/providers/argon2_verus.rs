use argon2_verus::{Algorithm, Argon2, Backend, Error, Params, Version};
use zeroize::Zeroize;
use zerokey_crypto_core::{
    Argon2idProfile, Argon2idProvider, InputLengths, KdfError, KdfInput, ProviderCapabilities,
};

pub struct VerusScalar;

impl Argon2idProvider for VerusScalar {
    const CAPABILITIES: ProviderCapabilities = ProviderCapabilities {
        max_associated_data_bytes: 64,
    };

    fn derive(
        profile: Argon2idProfile,
        input: KdfInput<'_>,
        output: &mut [u8],
    ) -> Result<(), KdfError> {
        let result = (|| {
            Self::CAPABILITIES.admit(InputLengths {
                password: input.password.len(),
                salt: input.salt.len(),
                secret: input.secret.len(),
                associated_data: input.associated_data.len(),
            })?;
            if output.len() != profile.output_bytes() {
                return Err(KdfError::InvalidProfile);
            }
            let params = Params {
                parallelism: profile.lanes(),
                memory_kib: profile.memory_kib(),
                iterations: profile.passes(),
            };
            Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
                .with_backend(Backend::Scalar)
                .hash_password_into_with_secret(
                    input.password,
                    input.salt,
                    input.secret,
                    input.associated_data,
                    output,
                )
                .map_err(|error| match error {
                    Error::MemoryAllocationFailed => KdfError::MemoryUnavailable,
                    _ => KdfError::ProviderFailure,
                })
        })();
        if result.is_err() {
            output.zeroize();
        }
        result
    }
}
