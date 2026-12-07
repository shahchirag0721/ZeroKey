use crate::resource::ContractError;

fn sextet(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// Checks structure and calculates decoded length without allocating ciphertext.
pub(crate) fn decoded_len(
    value: &str,
    limit: usize,
    forgiving: bool,
    unpadded: bool,
) -> Result<usize, ContractError> {
    use ContractError::{InputLimit, InvalidEncoding};
    if value.len() > limit {
        return Err(InputLimit);
    }
    let mut digits: usize = 0;
    let mut padding = 0;
    let mut last = 0;
    for byte in value.bytes() {
        if forgiving && is_ascii_space(byte) {
            continue;
        }
        if byte == b'=' {
            padding += 1;
            if padding > 2 {
                return Err(InvalidEncoding);
            }
        } else {
            if padding != 0 {
                return Err(InvalidEncoding);
            }
            last = sextet(byte).ok_or(InvalidEncoding)?;
            digits += 1;
        }
    }
    let remainder = digits % 4;
    if remainder == 1
        || (padding != 0 && remainder + padding != 4)
        || (!unpadded && padding == 0 && remainder != 0)
        || (!forgiving && ((remainder == 2 && last & 15 != 0) || (remainder == 3 && last & 3 != 0)))
    {
        return Err(InvalidEncoding);
    }
    Ok(digits / 4 * 3 + remainder.saturating_sub(1))
}

pub(crate) fn canonical(
    value: &str,
    min: usize,
    max: usize,
    unpadded: bool,
) -> Result<(), ContractError> {
    let count = decoded_len(value, max.div_ceil(3) * 4, false, unpadded)?;
    if (min..=max).contains(&count) {
        Ok(())
    } else {
        Err(ContractError::InvalidEncoding)
    }
}

/// Decode a strict standard alphabet into caller-owned storage. Complete
/// validation and capacity checks precede any write.
pub(crate) fn decode_canonical(
    value: &str,
    unpadded: bool,
    output: &mut [u8],
) -> Result<usize, ContractError> {
    decode(value, false, unpadded, output)
}

pub(crate) fn decode_forgiving(value: &str, output: &mut [u8]) -> Result<usize, ContractError> {
    decode(value, true, true, output)
}

fn decode(
    value: &str,
    forgiving: bool,
    unpadded: bool,
    output: &mut [u8],
) -> Result<usize, ContractError> {
    let count = decoded_len(value, value.len(), forgiving, unpadded)?;
    let bytes = output.get_mut(..count).ok_or(ContractError::OutputLimit)?;
    let mut bits = 0u16;
    let mut width = 0;
    let mut destination = bytes.iter_mut();
    for byte in value.bytes().take_while(|byte| *byte != b'=') {
        if forgiving && is_ascii_space(byte) {
            continue;
        }
        // The validation pass checked the alphabet and padding over the
        // same immutable input.
        let digit = sextet(byte).ok_or(ContractError::InvalidEncoding)?;
        bits = (bits << 6) | u16::from(digit);
        width += 6;
        if width >= 8 {
            width -= 8;
            *destination.next().ok_or(ContractError::InvalidEncoding)? = (bits >> width) as u8;
        }
    }
    Ok(count)
}

fn is_ascii_space(byte: u8) -> bool {
    matches!(byte, b'\t' | b'\n' | b'\x0c' | b'\r' | b' ')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn archive_decoding_matches_forgiving_base64_and_does_not_write_on_rejection() {
        let mut result = [0x99; 3];
        assert_eq!(decode_forgiving(" Z h \n=\x0c= ", &mut result), Ok(1));
        assert_eq!(result, [b'f', 0x99, 0x99]);
        assert_eq!(
            decode_canonical("Zh", true, &mut result),
            Err(ContractError::InvalidEncoding)
        );
        assert_eq!(
            decode_forgiving("Zh\x0b", &mut result),
            Err(ContractError::InvalidEncoding)
        );
        assert_eq!(
            decode_forgiving("Zm9v", &mut result[..2]),
            Err(ContractError::OutputLimit)
        );
        assert_eq!(result, [b'f', 0x99, 0x99]);
    }
}
