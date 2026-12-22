#![forbid(unsafe_code)]

use zerokey_crypto_core::{
    organization::{
        EnvelopeWireEncoding, MAX_GRANT_ENCODED_BYTES, SignatureDomain, decode_envelope,
        decode_historical_envelope,
    },
    readback_wire::{READBACK_FRAME_CAPACITY, ReadbackPhase, check_readback_frame},
    recovery_kit::{
        RecoveryKitFrameError, RecoveryKitV1Frame, RecoveryKitV1Header, V1_CONTAINER_LEN,
    },
    resource::ContractError,
};

pub fn check_recovery_kit(data: &[u8]) {
    use RecoveryKitFrameError::*;
    let expected_error = if data.len() != V1_CONTAINER_LEN {
        Some(ContainerLength)
    } else if !data.starts_with(b"ZKRECKIT") {
        Some(Magic)
    } else if data[8] != 1 {
        Some(UnsupportedVersion)
    } else if data[9] != 1 {
        Some(UnsupportedSuite)
    } else {
        None
    };

    match RecoveryKitV1Frame::parse(data) {
        Ok(frame) => {
            assert_eq!(expected_error, None);
            let header = frame.header();
            assert!(std::ptr::eq(&header.header_bytes()[..], &data[..38]));
            assert!(std::ptr::eq(header.salt(), &data[10..26]));
            assert!(std::ptr::eq(header.nonce(), &data[26..38]));
            assert!(std::ptr::eq(frame.ciphertext_and_tag(), &data[38..]));
        }
        Err(error) => assert_eq!(Some(error), expected_error),
    }

    if let Some((length, header)) = data.split_first_chunk::<4>() {
        let length = u32::from_le_bytes(*length) as usize;
        let parsed = RecoveryKitV1Header::parse(header, length);
        if length != V1_CONTAINER_LEN {
            assert_eq!(parsed, Err(ContainerLength));
        } else if header.len() != 38 {
            assert_eq!(parsed, Err(HeaderLength));
        }
    }
}

pub fn check_readback(data: &[u8]) {
    use ReadbackPhase::CheckMetadata;
    let metadata = check_readback_frame(data, CheckMetadata);
    let verified = check_readback_frame(
        data,
        ReadbackPhase::Finish {
            authenticated_root_matches: true,
        },
    );
    let wrong_root = check_readback_frame(
        data,
        ReadbackPhase::Finish {
            authenticated_root_matches: false,
        },
    );
    assert_eq!(metadata, verified);
    assert_eq!(wrong_root, metadata.and(Err(ContractError::InvalidProfile)));

    if data.len() > READBACK_FRAME_CAPACITY {
        assert_eq!(metadata, Err(ContractError::InputLimit));
    } else if let Some((policy, _)) = data.split_first_chunk::<4>() {
        let policy = u32::from_le_bytes(*policy);
        if policy > 1 {
            assert_eq!(metadata, Err(ContractError::UnsupportedFormat));
        }
        assert_eq!(ReadbackPhase::from_wire(policy).is_ok(), policy <= 2);
    }
    if metadata.is_ok() {
        let mut extended = [0; READBACK_FRAME_CAPACITY + 1];
        extended[..data.len()].copy_from_slice(data);
        assert!(check_readback_frame(&extended[..=data.len()], CheckMetadata).is_err());
        assert!(check_readback_frame(&data[..data.len() - 1], CheckMetadata).is_err());
    }
}

const ITEM_WIRE_LIMIT: usize = 1024 * 1024;
const MAX_ORGANIZATION_INPUT: usize = 4097;
const OUTER_PADDING: &str = "        ";
const CANARY: u8 = 0xA5;

pub fn check_organization(input: &[u8]) {
    use EnvelopeWireEncoding::{BrowserCanonical, HistoricalServer};
    if input.len() > MAX_ORGANIZATION_INPUT {
        return;
    }
    let Some((&control, payload)) = input.split_first() else {
        return;
    };
    let (domain, wire_limit) = match control & 3 {
        0 => (SignatureDomain::Item, ITEM_WIRE_LIMIT),
        1 => (SignatureDomain::Grant, MAX_GRANT_ENCODED_BYTES),
        _ => (SignatureDomain::MemberKey, MAX_GRANT_ENCODED_BYTES),
    };
    let expanded;
    let wire = match (control >> 2) & 3 {
        0 => match std::str::from_utf8(payload) {
            Ok(text) => text,
            Err(_) => return, // The public wire APIs take an already UTF-8 string.
        },
        1 => {
            // Exercise invalid decoded UTF-8 as well as text and padding.
            expanded = encode_base64(payload);
            &expanded
        }
        shape => {
            let mut wire = "A".repeat(wire_limit + usize::from(shape == 3));
            if control & 0x20 != 0 {
                wire.push_str(OUTER_PADDING);
            }
            expanded = wire;
            &expanded
        }
    };
    let ingress_limit = wire_limit + OUTER_PADDING.len();
    let capacity = if control & 0x10 == 0 {
        wire.len().min(wire_limit).div_ceil(4) * 3
    } else {
        1
    };
    let mut storage = vec![CANARY; capacity + 1];
    check_envelope(wire, domain, wire_limit, false, &mut storage, |output| {
        decode_envelope(domain, BrowserCanonical, wire, output)
    });
    check_envelope(wire, domain, wire_limit, true, &mut storage, |output| {
        decode_envelope(domain, HistoricalServer, wire, output)
    });
    check_envelope(wire, domain, ingress_limit, true, &mut storage, |output| {
        decode_historical_envelope(domain, wire, ingress_limit, output)
    });
}

fn check_envelope(
    wire: &str,
    domain: SignatureDomain,
    ingress_limit: usize,
    historical: bool,
    storage: &mut [u8],
    decode: impl for<'a> FnOnce(
        &'a mut [u8],
    ) -> Result<
        zerokey_crypto_core::organization::DecodedEnvelope<'a>,
        ContractError,
    >,
) {
    use ContractError::*;
    storage.fill(CANARY);
    let (guard, output) = storage.split_last_mut().expect("one guard byte");
    let parsed = decode(output);
    if matches!(domain, SignatureDomain::MemberKey) {
        assert!(matches!(parsed, Err(UnsupportedFormat)));
    } else if wire.len() > ingress_limit {
        assert!(matches!(parsed, Err(InputLimit)));
    }
    match parsed {
        Ok(decoded) => {
            let (address, length) = (decoded.text.as_ptr(), decoded.text.len());
            let wire = if historical {
                wire.trim_matches(ecmascript_space)
            } else {
                wire
            };
            let digits = wire.trim_end_matches('=');
            let expected_size = digits.len() * 6 / 8;
            let raw = &output[..expected_size];
            let canonical = encode_base64(raw);
            if historical {
                assert_eq!(canonical.trim_end_matches('='), digits);
            } else {
                assert_eq!(canonical, wire);
            }
            let text = std::str::from_utf8(raw).expect("decoder returned verified UTF-8");
            let text = if historical {
                text
            } else {
                text.strip_prefix('\u{feff}').unwrap_or(text)
            };
            assert_eq!((address, length), (text.as_ptr(), text.len()));
            assert!(output[expected_size..].iter().all(|&byte| byte == CANARY));
        }
        Err(InputLimit | OutputLimit | UnsupportedFormat) => {
            assert!(output.iter().all(|&byte| byte == CANARY));
        }
        Err(InvalidEncoding) => {} // Invalid decoded UTF-8 can clear the written region.
        Err(error) => panic!("unexpected wire error {error:?}"),
    }
    assert_eq!(*guard, CANARY);
}

fn ecmascript_space(c: char) -> bool {
    matches!(c, '\t'..='\r' | ' ' | '\u{00a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' |
        '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

fn encode_base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut text = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let first = chunk[0];
        let second = *chunk.get(1).unwrap_or(&0);
        let third = *chunk.get(2).unwrap_or(&0);
        text.push(char::from(ALPHABET[usize::from(first >> 2)]));
        text.push(char::from(
            ALPHABET[usize::from((first & 3) << 4 | second >> 4)],
        ));
        text.push(if chunk.len() > 1 {
            char::from(ALPHABET[usize::from((second & 15) << 2 | third >> 6)])
        } else {
            '='
        });
        text.push(if chunk.len() > 2 {
            char::from(ALPHABET[usize::from(third & 63)])
        } else {
            '='
        });
    }
    text
}
