#[cfg(feature = "rustcrypto")]
pub use rustcrypto::Provider as SelectedProvider;
#[cfg(all(feature = "verus", not(feature = "rustcrypto")))]
pub use verus::VerusScalar as SelectedProvider;

#[cfg(feature = "rustcrypto")]
mod rustcrypto {
    use argon2::{Algorithm, Argon2, AssociatedData, Block, ParamsBuilder, Version};
    use zeroize::Zeroizing;
    use zerokey_crypto_core::{
        Argon2idProfile, Argon2idProvider, KdfError, KdfInput, ProviderCapabilities,
    };

    pub struct Provider;

    impl Argon2idProvider for Provider {
        const CAPABILITIES: ProviderCapabilities = ProviderCapabilities {
            max_associated_data_bytes: AssociatedData::MAX_LEN,
        };

        fn derive(
            profile: Argon2idProfile,
            input: KdfInput<'_>,
            output: &mut [u8],
        ) -> Result<(), KdfError> {
            let params = ParamsBuilder::new()
                .m_cost(profile.memory_kib())
                .t_cost(profile.passes())
                .p_cost(profile.lanes())
                .data(
                    AssociatedData::new(input.associated_data)
                        .map_err(|_| KdfError::UnsupportedInput)?,
                )
                .output_len(profile.output_bytes())
                .build()
                .map_err(|_| KdfError::InvalidProfile)?;
            let mut blocks = Zeroizing::new(Vec::new());
            let count = params.block_count();
            blocks
                .try_reserve_exact(count)
                .map_err(|_| KdfError::MemoryUnavailable)?;
            blocks.resize(count, Block::default());
            Argon2::new_with_secret(input.secret, Algorithm::Argon2id, Version::V0x13, params)
                .map_err(|_| KdfError::UnsupportedInput)?
                .hash_password_into_with_memory(input.password, input.salt, output, &mut blocks[..])
                .map_err(|_| KdfError::ProviderFailure)
        }
    }
}

#[cfg(feature = "verus")]
#[path = "../../providers/argon2_verus.rs"]
mod verus;
