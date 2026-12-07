use crate::{
    generated_policy_v1::{ACCOUNT_PREFIX, GENERATED_KEY_ALPHABET},
    resource::ContractError,
};

pub use crate::generated_policy_v1::{
    ACCOUNT_CANONICAL_LEN, ACCOUNT_DISPLAY_LEN, RECOVERY_DISPLAY_LEN,
};
const PREFIX_LEN: usize = ACCOUNT_PREFIX.len();
const BODY_LEN: usize = ACCOUNT_CANONICAL_LEN - PREFIX_LEN;

/// Normalizes the current Account Key for the KDF. The caller owns `output`.
/// The historical reader accepts alphanumeric characters outside the generator alphabet.
pub fn normalize_account_key<'a>(
    input: &str,
    output: &'a mut [u8; ACCOUNT_CANONICAL_LEN],
    max_input_bytes: usize,
) -> Result<&'a str, ContractError> {
    output.fill(0);
    if input.len() > max_input_bytes {
        return Err(ContractError::InputLimit);
    }
    let mut written = 0;
    for character in input
        .chars()
        .flat_map(char::to_uppercase)
        .filter(char::is_ascii_alphanumeric)
    {
        let Some(byte) = output.get_mut(written) else {
            output.fill(0);
            return Err(ContractError::InvalidEncoding);
        };
        *byte = character as u8;
        written += 1;
    }
    match written {
        BODY_LEN => {
            output.copy_within(..BODY_LEN, PREFIX_LEN);
            output[..PREFIX_LEN].copy_from_slice(ACCOUNT_PREFIX);
        }
        ACCOUNT_CANONICAL_LEN if output.starts_with(ACCOUNT_PREFIX) => {}
        _ => {
            output.fill(0);
            return Err(ContractError::InvalidEncoding);
        }
    }
    core::str::from_utf8(output).map_err(|_| ContractError::InvalidEncoding)
}

pub fn format_account_key<'a>(
    canonical: &str,
    output: &'a mut [u8; ACCOUNT_DISPLAY_LEN],
) -> Result<&'a str, ContractError> {
    let bytes = canonical.as_bytes();
    if bytes.len() != ACCOUNT_CANONICAL_LEN
        || !bytes.starts_with(ACCOUNT_PREFIX)
        || !bytes[PREFIX_LEN..]
            .iter()
            .all(|byte| byte.is_ascii_uppercase() || byte.is_ascii_digit())
    {
        output.fill(0);
        return Err(ContractError::InvalidEncoding);
    }
    output[..PREFIX_LEN].copy_from_slice(ACCOUNT_PREFIX);
    for (group, chunk) in bytes[PREFIX_LEN..].chunks_exact(5).enumerate() {
        let start = PREFIX_LEN + 6 * group;
        output[start] = b'-';
        output[start + 1..start + 6].copy_from_slice(chunk);
    }
    core::str::from_utf8(output).map_err(|_| ContractError::InvalidEncoding)
}

fn recovery_groups(value: &str, ignore_ascii_case: bool) -> bool {
    value.len() == RECOVERY_DISPLAY_LEN
        && value.bytes().enumerate().all(|(index, byte)| {
            if index % 7 == 6 {
                byte == b'-'
            } else {
                GENERATED_KEY_ALPHABET.contains(&if ignore_ascii_case {
                    byte.to_ascii_uppercase()
                } else {
                    byte
                })
            }
        })
}

pub fn is_generated_recovery_key(value: &str) -> bool {
    recovery_groups(value, false)
}

/// Preserves the UTF-8 bytes of a trimmed historical key. Only generated
/// keys with lowercase ASCII require a copy to the caller's output buffer.
pub fn normalize_recovery_key<'a>(
    input: &'a str,
    output: &'a mut [u8; RECOVERY_DISPLAY_LEN],
    max_input_bytes: usize,
) -> Result<&'a str, ContractError> {
    output.fill(0);
    if input.len() > max_input_bytes {
        return Err(ContractError::InputLimit);
    }
    let trimmed = input.trim_matches(crate::text::ecmascript_whitespace);
    if !recovery_groups(trimmed, true) || !trimmed.bytes().any(|byte| byte.is_ascii_lowercase()) {
        return Ok(trimmed);
    }
    output.copy_from_slice(trimmed.as_bytes());
    output.make_ascii_uppercase();
    core::str::from_utf8(output).map_err(|_| ContractError::InvalidEncoding)
}
