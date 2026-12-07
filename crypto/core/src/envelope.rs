use crate::{
    base64,
    generated_policy_v1::{
        ITEM_ENVELOPE_CURRENT, ITEM_ENVELOPE_LEGACY, LEGACY_KDF_ALGORITHM, LEGACY_NONCE_MAX_BYTES,
        LEGACY_SALT_MAX_BYTES, LEGACY_SALT_MIN_BYTES, ROOT_WRAP_CURRENT, ROOT_WRAP_LEGACY,
        WRAP_NONCE_BYTES, WRAP_SALT_BYTES, WRAPPED_KEY_BYTES,
    },
    policy::{ArgonWorkFactors, JS_SAFE_INTEGER},
    resource::ContractError,
};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum WrapPurpose {
    Master,
    Recovery,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct RootWrapMetadata<'a> {
    pub version: u32,
    pub purpose: WrapPurpose,
    pub algorithm: &'a str,
    pub salt: &'a str,
    pub work: ArgonWorkFactors,
    pub generation: u64,
}

impl RootWrapMetadata<'_> {
    pub fn validate(
        self,
        purpose: WrapPurpose,
        legacy_recovery: bool,
    ) -> Result<Self, ContractError> {
        if self.purpose != purpose {
            return Err(ContractError::ScopeMismatch);
        }
        if self.algorithm != LEGACY_KDF_ALGORITHM {
            return Err(ContractError::UnsupportedFormat);
        }
        match self.version {
            ROOT_WRAP_LEGACY
                if purpose == WrapPurpose::Recovery && legacy_recovery && self.generation == 0 =>
            {
                base64::canonical(
                    self.salt,
                    LEGACY_SALT_MIN_BYTES,
                    LEGACY_SALT_MAX_BYTES,
                    true,
                )?;
            }
            ROOT_WRAP_CURRENT if (1..=JS_SAFE_INTEGER).contains(&self.generation) => {
                base64::canonical(self.salt, WRAP_SALT_BYTES, WRAP_SALT_BYTES, false)?
            }
            ROOT_WRAP_LEGACY | ROOT_WRAP_CURRENT => return Err(ContractError::InvalidProfile),
            _ => return Err(ContractError::UnsupportedFormat),
        }
        if !self.work.browser_supported() {
            return Err(ContractError::InvalidProfile);
        }
        Ok(self)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct WrappedKey<'a> {
    pub ciphertext: &'a str,
    pub nonce: &'a str,
}

/// Binary view of an admitted encrypted key envelope. This contains only
/// ciphertext, authentication tag and nonce.
pub struct DecodedWrappedKey {
    ciphertext: [u8; WRAPPED_KEY_BYTES],
    nonce: [u8; LEGACY_NONCE_MAX_BYTES],
    nonce_length: usize,
}

impl DecodedWrappedKey {
    pub fn ciphertext_and_tag(&self) -> &[u8; WRAPPED_KEY_BYTES] {
        &self.ciphertext
    }

    pub fn nonce(&self) -> &[u8] {
        &self.nonce[..self.nonce_length]
    }
}

impl WrappedKey<'_> {
    pub(crate) fn decode(self, legacy: bool) -> Result<DecodedWrappedKey, ContractError> {
        self.validate(legacy)?;
        let mut ciphertext = [0; WRAPPED_KEY_BYTES];
        let mut nonce = [0; LEGACY_NONCE_MAX_BYTES];
        base64::decode_canonical(self.ciphertext, false, &mut ciphertext)?;
        let nonce_length = base64::decode_canonical(self.nonce, legacy, &mut nonce)?;
        Ok(DecodedWrappedKey {
            ciphertext,
            nonce,
            nonce_length,
        })
    }

    pub(crate) fn validate(self, legacy_nonce: bool) -> Result<(), ContractError> {
        base64::canonical(self.ciphertext, WRAPPED_KEY_BYTES, WRAPPED_KEY_BYTES, false)?;
        base64::canonical(
            self.nonce,
            WRAP_NONCE_BYTES,
            if legacy_nonce {
                LEGACY_NONCE_MAX_BYTES
            } else {
                WRAP_NONCE_BYTES
            },
            legacy_nonce,
        )
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct PersonalItemEnvelope<'a> {
    pub version: u32,
    pub wrap: WrappedKey<'a>,
}

impl PersonalItemEnvelope<'_> {
    pub fn decode(self) -> Result<DecodedWrappedKey, ContractError> {
        if !matches!(self.version, ITEM_ENVELOPE_LEGACY | ITEM_ENVELOPE_CURRENT) {
            return Err(ContractError::UnsupportedFormat);
        }
        self.wrap.decode(self.version == ITEM_ENVELOPE_LEGACY)
    }

    pub fn validate(self, new_wrap: bool) -> Result<Self, ContractError> {
        if !matches!(self.version, ITEM_ENVELOPE_LEGACY | ITEM_ENVELOPE_CURRENT) {
            return Err(ContractError::UnsupportedFormat);
        }
        self.wrap
            .validate(self.version == ITEM_ENVELOPE_LEGACY && !new_wrap)?;
        Ok(self)
    }
}
