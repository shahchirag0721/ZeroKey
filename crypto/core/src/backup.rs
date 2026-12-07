use crate::{
    base64,
    generated_policy_v1::{
        BACKUP_V1_ALGORITHM, BACKUP_V1_FORMAT, BACKUP_V1_VERSION, GCM_TAG_BYTES,
        LEGACY_KDF_ALGORITHM, WRAP_NONCE_BYTES, WRAP_SALT_BYTES,
    },
    policy::ArgonWorkFactors,
    resource::ContractError,
};

/// Parsed JSON values supplied by a host decoder after a checked file read.
/// This validates the V1 frame without allocating or reading its plaintext.
#[derive(Clone, Copy, Debug)]
pub struct BackupV1Metadata<'a> {
    pub format: &'a str,
    pub version: u32,
    pub algorithm: &'a str,
    pub kdf: &'a str,
    pub work: ArgonWorkFactors,
    pub salt: &'a str,
    pub nonce: &'a str,
    pub ciphertext: &'a str,
}

#[derive(Clone, Copy, Debug)]
pub struct BackupReadLimits {
    pub file_bytes: usize,
    pub encoded_field_bytes: usize,
    pub ciphertext_bytes: usize,
}

pub struct BackupV1Header {
    pub salt: [u8; WRAP_SALT_BYTES],
    pub nonce: [u8; WRAP_NONCE_BYTES],
}

impl BackupReadLimits {
    /// Check the immutable input length before asking the host to parse JSON.
    pub fn admit_file(self, actual_file_bytes: usize) -> Result<(), ContractError> {
        if actual_file_bytes > self.file_bytes {
            return Err(ContractError::InputLimit);
        }
        Ok(())
    }
}

impl BackupV1Metadata<'_> {
    /// Decode an already size-admitted frame with the same forgiving Base64
    /// semantics as the historical browser archive reader.
    pub fn decode_into(
        self,
        limits: BackupReadLimits,
        ciphertext: &mut [u8],
    ) -> Result<BackupV1Header, ContractError> {
        if self.validate_bounded(limits)? != ciphertext.len() {
            return Err(ContractError::OutputLimit);
        }
        let mut header = BackupV1Header {
            salt: [0; WRAP_SALT_BYTES],
            nonce: [0; WRAP_NONCE_BYTES],
        };
        base64::decode_forgiving(self.salt, &mut header.salt)?;
        base64::decode_forgiving(self.nonce, &mut header.nonce)?;
        base64::decode_forgiving(self.ciphertext, ciphertext)?;
        Ok(header)
    }

    pub fn validate_bounded(self, limits: BackupReadLimits) -> Result<usize, ContractError> {
        let ciphertext = self.validate(limits.encoded_field_bytes)?;
        if ciphertext > limits.ciphertext_bytes {
            return Err(ContractError::InputLimit);
        }
        Ok(ciphertext)
    }
    pub fn validate(self, max_field_bytes: usize) -> Result<usize, ContractError> {
        if self.format != BACKUP_V1_FORMAT
            || self.version != BACKUP_V1_VERSION
            || self.algorithm != BACKUP_V1_ALGORITHM
            || self.kdf != LEGACY_KDF_ALGORITHM
            || self.work != ArgonWorkFactors::BACKUP_V1
        {
            return Err(ContractError::UnsupportedFormat);
        }
        // The historical .zkx reader uses atob, including its permitted
        // whitespace, unpadded lengths and discarded final pad bits.
        let length = |value| base64::decoded_len(value, max_field_bytes, true, true);
        if length(self.salt)? != WRAP_SALT_BYTES || length(self.nonce)? != WRAP_NONCE_BYTES {
            return Err(ContractError::InvalidEncoding);
        }
        let ciphertext = length(self.ciphertext)?;
        if ciphertext > GCM_TAG_BYTES {
            Ok(ciphertext)
        } else {
            Err(ContractError::InvalidEncoding)
        }
    }
}
