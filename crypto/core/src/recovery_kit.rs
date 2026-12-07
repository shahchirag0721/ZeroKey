//! Structural admission for the historical ZeroKey Recovery Kit V1 container.

use crate::generated_policy_v1::{
    ACCOUNT_CANONICAL_LEN, GCM_TAG_BYTES, KIT_MAGIC, KIT_SUITE, KIT_VERSION, RECOVERY_DISPLAY_LEN,
    VAULT_WRAP, WRAP_NONCE_BYTES, WRAP_SALT_BYTES,
};
use crate::{policy::ArgonWorkFactors, resource::ContractError, text::ecmascript_whitespace};
const SALT_START: usize = KIT_MAGIC.len() + 2;
const NONCE_START: usize = SALT_START + WRAP_SALT_BYTES;

pub const V1_CREDENTIAL_PAYLOAD_LEN: usize = ACCOUNT_CANONICAL_LEN + RECOVERY_DISPLAY_LEN;
pub const V1_HEADER_LEN: usize = NONCE_START + WRAP_NONCE_BYTES;
pub const V1_CONTAINER_LEN: usize = V1_HEADER_LEN + V1_CREDENTIAL_PAYLOAD_LEN + GCM_TAG_BYTES;
// Recovery Kit V1 uses the same fixed work factors as the frozen V1 vault wrap.
pub const V1_WORK: ArgonWorkFactors = VAULT_WRAP;

/// Match the existing V1 browser policy in UTF-16 units. Hash the original
/// UTF-8 passphrase after validation, including any admitted whitespace.
pub fn admit_v1_passphrase(passphrase: &str) -> Result<(), ContractError> {
    if passphrase.encode_utf16().take(129).count() > 128
        || passphrase
            .trim_matches(ecmascript_whitespace)
            .encode_utf16()
            .count()
            < 20
    {
        return Err(ContractError::InvalidEncoding);
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecoveryKitFrameError {
    ContainerLength,
    HeaderLength,
    Magic,
    UnsupportedVersion,
    UnsupportedSuite,
}

/// A structurally valid header. The contents become authenticated only after
/// successful AES-GCM decryption with these original bytes as associated data.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RecoveryKitV1Header<'a>(&'a [u8; V1_HEADER_LEN]);

/// Read complete V1 frames from a single immutable snapshot so the header
/// given to AEAD cannot accidentally come from a different file.
pub struct RecoveryKitV1Frame<'a> {
    header: RecoveryKitV1Header<'a>,
    ciphertext_and_tag: &'a [u8],
}

impl<'a> RecoveryKitV1Frame<'a> {
    pub fn parse(container: &'a [u8]) -> Result<Self, RecoveryKitFrameError> {
        let (header, ciphertext_and_tag) = container
            .split_at_checked(V1_HEADER_LEN)
            .ok_or(RecoveryKitFrameError::ContainerLength)?;
        Ok(Self {
            header: RecoveryKitV1Header::parse(header, container.len())?,
            ciphertext_and_tag,
        })
    }

    pub fn header(&self) -> RecoveryKitV1Header<'a> {
        self.header
    }

    /// Authentication and credential decoding remain with the local provider.
    pub fn ciphertext_and_tag(&self) -> &'a [u8] {
        self.ciphertext_and_tag
    }
}

impl<'a> RecoveryKitV1Header<'a> {
    /// Serialize the existing V1 framing with independently generated salt and nonce.
    pub fn encode(
        salt: &[u8; WRAP_SALT_BYTES],
        nonce: &[u8; WRAP_NONCE_BYTES],
    ) -> [u8; V1_HEADER_LEN] {
        let mut header = [0; V1_HEADER_LEN];
        header[..KIT_MAGIC.len()].copy_from_slice(KIT_MAGIC);
        header[KIT_MAGIC.len()] = KIT_VERSION;
        header[KIT_MAGIC.len() + 1] = KIT_SUITE;
        header[SALT_START..NONCE_START].copy_from_slice(salt);
        header[NONCE_START..].copy_from_slice(nonce);
        header
    }

    /// Use the total length of the same immutable container snapshot as `header`.
    /// The caller retains the ciphertext and all secret material.
    pub fn parse(header: &'a [u8], container_len: usize) -> Result<Self, RecoveryKitFrameError> {
        if container_len != V1_CONTAINER_LEN {
            return Err(RecoveryKitFrameError::ContainerLength);
        }
        let header: &[u8; V1_HEADER_LEN] = header
            .try_into()
            .map_err(|_| RecoveryKitFrameError::HeaderLength)?;
        if !header.starts_with(KIT_MAGIC) {
            return Err(RecoveryKitFrameError::Magic);
        }
        if header[KIT_MAGIC.len()] != KIT_VERSION {
            return Err(RecoveryKitFrameError::UnsupportedVersion);
        }
        if header[KIT_MAGIC.len() + 1] != KIT_SUITE {
            return Err(RecoveryKitFrameError::UnsupportedSuite);
        }
        Ok(Self(header))
    }

    pub fn header_bytes(self) -> &'a [u8; V1_HEADER_LEN] {
        self.0
    }

    pub fn salt(self) -> &'a [u8] {
        &self.0[SALT_START..NONCE_START]
    }

    pub fn nonce(self) -> &'a [u8] {
        &self.0[NONCE_START..]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_header() -> [u8; V1_HEADER_LEN] {
        *b"ZKRECKIT\x01\x01abcdefghijklmnop123456789ABC"
    }

    #[test]
    fn writer_preserves_the_historical_header_bytes() {
        assert_eq!(
            RecoveryKitV1Header::encode(b"abcdefghijklmnop", b"123456789ABC"),
            valid_header(),
        );
    }

    #[test]
    fn protection_passphrase_counts_utf16_units_and_keeps_original_bytes() {
        assert_eq!(
            admit_v1_passphrase("\u{feff}😀😀😀😀😀😀😀😀😀😀 \u{2028}"),
            Ok(())
        );
        assert_eq!(
            admit_v1_passphrase("\u{feff}😀😀😀😀😀😀😀😀😀 \u{2028}"),
            Err(ContractError::InvalidEncoding),
        );
        let ascii = [b'a'; 129];
        assert_eq!(
            admit_v1_passphrase(core::str::from_utf8(&ascii[..128]).unwrap()),
            Ok(())
        );
        assert_eq!(
            admit_v1_passphrase(core::str::from_utf8(&ascii).unwrap()),
            Err(ContractError::InvalidEncoding),
        );
    }

    #[test]
    fn borrows_exact_v1_aad_salt_and_nonce() {
        let header = valid_header();
        let parsed = RecoveryKitV1Header::parse(&header, 113).expect("V1 header");
        assert!(core::ptr::eq(parsed.header_bytes(), &header));
        assert_eq!(parsed.salt(), b"abcdefghijklmnop");
        assert_eq!(parsed.nonce(), b"123456789ABC");
    }

    #[test]
    fn complete_frame_borrows_all_bytes_from_the_same_snapshot() {
        let mut container = [0; V1_CONTAINER_LEN];
        container[..V1_HEADER_LEN].copy_from_slice(&valid_header());
        let frame = RecoveryKitV1Frame::parse(&container).expect("V1 frame");
        assert_eq!(frame.header().header_bytes().as_ptr(), container.as_ptr());
        assert!(core::ptr::eq(
            frame.ciphertext_and_tag(),
            &container[V1_HEADER_LEN..],
        ));
    }

    #[test]
    fn rejects_truncated_or_extended_header_and_container() {
        let header = valid_header();
        for length in 0..V1_HEADER_LEN {
            assert_eq!(
                RecoveryKitV1Header::parse(&header[..length], 113),
                Err(RecoveryKitFrameError::HeaderLength)
            );
        }
        assert_eq!(
            RecoveryKitV1Header::parse(&[0; V1_HEADER_LEN + 1], 113),
            Err(RecoveryKitFrameError::HeaderLength)
        );
        for length in [0, 112, 114, usize::MAX] {
            assert_eq!(
                RecoveryKitV1Header::parse(&header, length),
                Err(RecoveryKitFrameError::ContainerLength)
            );
        }
    }

    #[test]
    fn rejects_every_unknown_version_and_suite() {
        let mut header = valid_header();
        for value in 0..=u8::MAX {
            if value == 1 {
                continue;
            }
            header[8] = value;
            assert_eq!(
                RecoveryKitV1Header::parse(&header, 113),
                Err(RecoveryKitFrameError::UnsupportedVersion)
            );
            header[8] = 1;
            header[9] = value;
            assert_eq!(
                RecoveryKitV1Header::parse(&header, 113),
                Err(RecoveryKitFrameError::UnsupportedSuite)
            );
            header[9] = 1;
        }
    }
}
