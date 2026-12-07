use super::{Error, Reader, TestResult, reply};
use zerokey_crypto_core::{
    backup::BackupReadLimits,
    migration::{Delivery, MigrationDecision, reconcile_transition},
    operation::{OperationTicket, VaultScope},
    organization::{
        GrantBinding, GrantMetadata, GrantRuntime, SignatureValue, write_signing_text_with_numbers,
    },
};

#[path = "../../adapters/ecmascript_number.rs"]
mod ecmascript_number;

#[cfg(cross_platform_conformance)]
use zerokey_crypto_core::{
    migration::{PersonalProfileReadback, ReadbackPolicy},
    organization::{EnvelopeSigningBudget, write_envelope_signing_text},
};

#[cfg(cross_platform_conformance)]
const SYNTHETIC_CIPHERTEXT: [u8; 16_384] = [b'A'; 16_384];

fn utf16<'a>(reader: &mut Reader<'_>, output: &'a mut [u16; 128]) -> TestResult<&'a [u16]> {
    let length = reader.u32()? as usize;
    let buffer = output.get_mut(..length).ok_or(Error::InputLimit)?;
    for (unit, bytes) in buffer
        .iter_mut()
        .zip(reader.bytes(length * 2)?.chunks_exact(2))
    {
        *unit = u16::from_le_bytes([bytes[0], bytes[1]]);
    }
    Ok(buffer)
}

fn sign(reader: &mut Reader<'_>, output: &mut [u8]) -> TestResult<usize> {
    let domain = reader.signature_domain()?;
    let number = f64::from_bits(reader.u64()?);
    let mut units = [[0; 128]; 3];
    let [key, other, value] = &mut units;
    let key = utf16(reader, key)?;
    let other = utf16(reader, other)?;
    let value = utf16(reader, value)?;
    let fields = [
        (key, SignatureValue::TextUtf16(value)),
        (other, SignatureValue::Number(number)),
    ];
    write_signing_text_with_numbers(
        domain,
        SignatureValue::ObjectUtf16(&fields),
        ecmascript_number::write_finite,
        output,
    )
    .map(str::len)
}

type UseValue<'input, 'callback> = dyn for<'value> FnMut(&mut Reader<'input>, &mut usize, SignatureValue<'value>) -> TestResult<usize>
    + 'callback;

const MAX_FIXTURE_FIELDS: usize = 24;

// Decode the synthetic transport into the same typed tree a platform binds.
// Stack slots stay borrowed until the single canonical writer consumes them.
fn with_value<'input>(
    reader: &mut Reader<'input>,
    budget: &mut usize,
    depth: usize,
    use_value: &mut UseValue<'input, '_>,
) -> TestResult<usize> {
    if *budget == 0 || depth > 16 {
        return Err(Error::InputLimit);
    }
    *budget -= 1;
    let scalar = match reader.u32()? {
        0 => SignatureValue::Null,
        1 => SignatureValue::Boolean(reader.flag()?),
        2 => SignatureValue::Number(f64::from_bits(reader.u64()?)),
        3 => {
            let mut units = [0; 128];
            let text = utf16(reader, &mut units)?;
            return use_value(reader, budget, SignatureValue::TextUtf16(text));
        }
        #[cfg(cross_platform_conformance)]
        6 => {
            let size = reader.u32()? as usize;
            let bytes = SYNTHETIC_CIPHERTEXT.get(..size).ok_or(Error::InputLimit)?;
            SignatureValue::Text(core::str::from_utf8(bytes).map_err(|_| Error::InvalidEncoding)?)
        }
        kind @ (4 | 5) => {
            let count = reader.u32()? as usize;
            if count > MAX_FIXTURE_FIELDS || count > *budget {
                return Err(Error::InputLimit);
            }
            return if kind == 4 {
                with_array(reader, budget, depth, count, &[], use_value)
            } else {
                with_object(reader, budget, depth, count, &[], use_value)
            };
        }
        _ => return Err(Error::InvalidEncoding),
    };
    use_value(reader, budget, scalar)
}

fn with_array<'input>(
    reader: &mut Reader<'input>,
    budget: &mut usize,
    depth: usize,
    count: usize,
    values: &[SignatureValue<'_>],
    use_value: &mut UseValue<'input, '_>,
) -> TestResult<usize> {
    if values.len() == count {
        return use_value(reader, budget, SignatureValue::Array(values));
    }
    with_value(reader, budget, depth + 1, &mut |reader, budget, value| {
        let mut next = [SignatureValue::Null; MAX_FIXTURE_FIELDS];
        next[..values.len()].copy_from_slice(values);
        next[values.len()] = value;
        with_array(
            reader,
            budget,
            depth,
            count,
            &next[..values.len() + 1],
            use_value,
        )
    })
}

fn with_object<'input>(
    reader: &mut Reader<'input>,
    budget: &mut usize,
    depth: usize,
    count: usize,
    fields: &[(&[u16], SignatureValue<'_>)],
    use_value: &mut UseValue<'input, '_>,
) -> TestResult<usize> {
    if fields.len() == count {
        return use_value(reader, budget, SignatureValue::ObjectUtf16(fields));
    }
    let mut units = [0; 128];
    let key = utf16(reader, &mut units)?;
    with_value(reader, budget, depth + 1, &mut |reader, budget, value| {
        let mut next = [(&[][..], SignatureValue::Null); MAX_FIXTURE_FIELDS];
        next[..fields.len()].copy_from_slice(fields);
        next[fields.len()] = (key, value);
        with_object(
            reader,
            budget,
            depth,
            count,
            &next[..fields.len() + 1],
            use_value,
        )
    })
}

fn ticket<'a>(reader: &mut Reader<'a>) -> TestResult<OperationTicket<'a>> {
    let scope = match reader.u32()? {
        0 => VaultScope::Personal {
            account: reader.text()?,
        },
        1 => VaultScope::Organization {
            account: reader.text()?,
            tenant: reader.text()?,
            vault: reader.text()?,
        },
        _ => return Err(Error::ScopeMismatch),
    };
    OperationTicket::capture(scope, reader.u64()?, reader.u64()?)
}

fn grant_identity<'a>(reader: &mut Reader<'a>) -> TestResult<GrantBinding<'a>> {
    Ok(GrantBinding {
        tenant: reader.text()?,
        vault: reader.text()?,
        recipient: reader.text()?,
        issuer: reader.text()?,
        vault_generation: reader.u64()?,
        grant_generation: reader.u64()?,
    })
}

pub(super) fn evaluate(
    command: u32,
    reader: &mut Reader<'_>,
    output: &mut [u8],
) -> TestResult<usize> {
    match command {
        14 => sign(reader, output),
        #[cfg(cross_platform_conformance)]
        20 => {
            let policy = if reader.flag()? {
                ReadbackPolicy::RecoveryWithLegacyGeneration
            } else {
                ReadbackPolicy::Exact
            };
            let initial = ticket(reader)?;
            let before = ticket(reader)?;
            let after = ticket(reader)?;
            let cancelled_before = reader.flag()?;
            let cancelled_after = reader.flag()?;
            let root_matches = reader.flag()?;
            let expected = reader.vault()?;
            let actual = reader.vault()?;
            let prepared = PersonalProfileReadback::prepare(initial, expected, policy)?;
            let pending = prepared.check_metadata(before, cancelled_before, actual)?;
            if pending.profile() != &actual
                || pending.complete(after, cancelled_after, root_matches)? != actual
            {
                return Err(Error::InvalidProfile);
            }
            Ok(0)
        }
        15 => {
            let prepared = ticket(reader)?;
            let current = ticket(reader)?;
            let delivery = match reader.u32()? {
                0 => Delivery::Committed,
                1 => Delivery::Uncertain,
                2 => Delivery::Rejected,
                _ => return Err(Error::InvalidEncoding),
            };
            let decision =
                reconcile_transition(prepared, current, reader.flag()?, delivery, reader.flag()?)?;
            reply(
                output,
                &[u8::from(
                    decision == MigrationDecision::ReadCommittedProfile,
                )],
            )
        }
        16 => {
            let expected = grant_identity(reader)?;
            let grant = GrantMetadata {
                version: reader.u32()?,
                kind: reader.text()?,
                scope: reader.text()?,
                algorithm: reader.text()?,
                wrap_format: reader.text()?,
                identity: grant_identity(reader)?,
                runtime: GrantRuntime {
                    kind: reader.text()?,
                    execution_mode: reader.text()?,
                    hierarchy_version: reader.u32()?,
                    organization_root_generation: reader.u32()?,
                    tenant: reader.text()?,
                    vault: reader.text()?,
                    issuer: reader.text()?,
                    vault_generation: reader.u64()?,
                    grant_generation: reader.u64()?,
                },
                can_read: reader.flag()?,
                can_manage: reader.flag()?,
            };
            grant.validate_binding(expected)?;
            Ok(0)
        }
        17 => {
            let limits = BackupReadLimits {
                file_bytes: reader.u32()? as usize,
                encoded_field_bytes: reader.u32()? as usize,
                ciphertext_bytes: reader.u32()? as usize,
            };
            let size = reader.u32()? as usize;
            limits.admit_file(size)?;
            let frame = reader.backup()?;
            reply(
                output,
                &(frame.validate_bounded(limits)? as u32).to_le_bytes(),
            )
        }
        18 => {
            let domain = reader.signature_domain()?;
            with_value(reader, &mut 160, 0, &mut |_, _, value| {
                write_signing_text_with_numbers(
                    domain,
                    value,
                    ecmascript_number::write_finite,
                    output,
                )
                .map(str::len)
            })
        }
        #[cfg(cross_platform_conformance)]
        19 => {
            let domain = reader.signature_domain()?;
            let envelope_budget = EnvelopeSigningBudget::admit(domain, reader.u32()? as usize)?;
            with_value(reader, &mut 160, 0, &mut |_, _, value| {
                write_envelope_signing_text(
                    envelope_budget,
                    value,
                    ecmascript_number::write_finite,
                    output,
                )
                .map(str::len)
            })
        }
        _ => Err(Error::UnsupportedFormat),
    }
}
