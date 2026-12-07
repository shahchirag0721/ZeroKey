//! Bounded signing text for typed Organization metadata. Hosts that accept
//! fractional numbers supply an ECMAScript-compatible finite-number formatter.

use crate::{
    base64, generated_policy_v1 as policy, migration::positive_revision, resource::ContractError,
    text::ecmascript_whitespace,
};
use core::fmt::{self, Write};

const MAX_FIELDS: usize = 64;
const MAX_DEPTH: usize = 16;
const MAX_NODES: usize = 2048;
const MAX_TEXT_BYTES: usize = 65536;
const MAX_ITEM_ENCODED_BYTES: usize = 1024 * 1024;
pub const MAX_GRANT_ENCODED_BYTES: usize = 128 * 1024;
// Canonical decimal number tokens may expand relative to the input JSON.
const MAX_CANONICAL_NUMBER_BYTES: usize = 32;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct GrantBinding<'a> {
    pub tenant: &'a str,
    pub vault: &'a str,
    pub recipient: &'a str,
    pub issuer: &'a str,
    pub vault_generation: u64,
    pub grant_generation: u64,
}

impl GrantBinding<'_> {
    pub(crate) fn validate(self) -> Result<(), ContractError> {
        if !positive_revision(self.vault_generation) || !positive_revision(self.grant_generation) {
            return Err(ContractError::RevisionConflict);
        }
        if [self.tenant, self.vault, self.recipient, self.issuer]
            .iter()
            .any(|id| id.is_empty() || id.len() > 128)
        {
            return Err(ContractError::ScopeMismatch);
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug)]
pub struct GrantMetadata<'a> {
    pub version: u32,
    pub kind: &'a str,
    pub scope: &'a str,
    pub algorithm: &'a str,
    pub wrap_format: &'a str,
    pub identity: GrantBinding<'a>,
    pub runtime: GrantRuntime<'a>,
    pub can_read: bool,
    pub can_manage: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct GrantRuntime<'a> {
    pub kind: &'a str,
    pub execution_mode: &'a str,
    pub hierarchy_version: u32,
    pub organization_root_generation: u32,
    pub tenant: &'a str,
    pub vault: &'a str,
    pub issuer: &'a str,
    pub vault_generation: u64,
    pub grant_generation: u64,
}

impl GrantMetadata<'_> {
    /// Structural and scope checks only. The host still verifies recipient
    /// fingerprint, signature, associated data and authenticated decryption.
    pub fn validate_binding(self, expected: GrantBinding<'_>) -> Result<(), ContractError> {
        let runtime = self.runtime;
        if self.version != policy::ORG_ENVELOPE_VERSION
            || self.kind != policy::ORG_GRANT_KIND
            || self.scope != policy::ORG_GRANT_SCOPE
            || self.algorithm != policy::ORG_ENVELOPE_ALGORITHM
            || self.wrap_format != policy::ORG_GRANT_WRAP_FORMAT
            || runtime.kind != policy::ORG_RUNTIME_KIND
            || runtime.execution_mode != policy::ORG_EXECUTION_MODE
            || !(1..=policy::ORG_MAX_HIERARCHY_VERSION).contains(&runtime.hierarchy_version)
            || !(1..=policy::ORG_MAX_ROOT_GENERATION)
                .contains(&runtime.organization_root_generation)
        {
            return Err(ContractError::UnsupportedFormat);
        }
        expected.validate()?;
        if self.identity != expected
            || runtime.tenant != expected.tenant
            || runtime.vault != expected.vault
            || runtime.issuer != expected.issuer
            || runtime.vault_generation != expected.vault_generation
            || runtime.grant_generation != expected.grant_generation
            || !(self.can_read || self.can_manage)
        {
            return Err(ContractError::ScopeMismatch);
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug)]
pub enum SignatureDomain {
    Item,
    Grant,
    MemberKey,
}

impl SignatureDomain {
    const fn label(self) -> &'static str {
        match self {
            Self::Item => policy::ORG_ITEM_SIGNING_DOMAIN,
            Self::Grant => policy::ORG_GRANT_SIGNING_DOMAIN,
            Self::MemberKey => policy::ORG_MEMBER_SIGNING_DOMAIN,
        }
    }
}

/// Output budget for the typed projection of an existing Organization envelope.
/// The host measures the Base64 wire length, then validates and decodes that
/// same envelope as strict UTF-8 JSON before constructing the signing value.
#[derive(Clone, Copy, Debug)]
pub struct EnvelopeSigningBudget {
    domain: SignatureDomain,
    canonical_byte_limit: usize,
}

impl EnvelopeSigningBudget {
    pub fn admit(domain: SignatureDomain, encoded_bytes: usize) -> Result<Self, ContractError> {
        if encoded_bytes == 0 || encoded_bytes > domain.envelope_wire_limit()? {
            return Err(ContractError::InputLimit);
        }
        // Round up for callers that accept historical unpadded Base64. The
        // protocol wire ceiling is checked before calculating the byte count.
        let decoded_upper_bound = encoded_bytes.div_ceil(4) * 3;
        Ok(Self {
            domain,
            canonical_byte_limit: decoded_upper_bound
                + MAX_NODES * MAX_CANONICAL_NUMBER_BYTES
                + domain.label().len()
                + 1,
        })
    }

    pub const fn canonical_byte_limit(self) -> usize {
        self.canonical_byte_limit
    }
}

impl SignatureDomain {
    fn envelope_wire_limit(self) -> Result<usize, ContractError> {
        match self {
            Self::Item => Ok(MAX_ITEM_ENCODED_BYTES),
            Self::Grant => Ok(MAX_GRANT_ENCODED_BYTES),
            Self::MemberKey => Err(ContractError::UnsupportedFormat),
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EnvelopeWireEncoding {
    BrowserCanonical,
    HistoricalServer,
}

/// A bounded UTF-8 input paired with the signing budget for its wire envelope.
/// The host parses JSON and validates its schema and signature independently.
#[derive(Debug)]
pub struct DecodedEnvelope<'a> {
    pub text: &'a str,
    pub signing_budget: EnvelopeSigningBudget,
}

pub fn decode_envelope<'a>(
    domain: SignatureDomain,
    encoding: EnvelopeWireEncoding,
    wire: &str,
    output: &'a mut [u8],
) -> Result<DecodedEnvelope<'a>, ContractError> {
    let limit = domain.envelope_wire_limit()?;
    decode_bounded_envelope(domain, encoding, wire, limit, output)
}

/// Use when an existing ingress boundary admits a larger raw field than the
/// envelope's own limit. Measure the raw UTF-8 bytes against that boundary
/// before trimming and enforce the domain limit on the complete Base64 wire.
/// Lossy UTF-8 replacement is intentionally excluded from historical reads.
pub fn decode_historical_envelope<'a>(
    domain: SignatureDomain,
    wire: &str,
    ingress_limit: usize,
    output: &'a mut [u8],
) -> Result<DecodedEnvelope<'a>, ContractError> {
    domain.envelope_wire_limit()?;
    decode_bounded_envelope(
        domain,
        EnvelopeWireEncoding::HistoricalServer,
        wire,
        ingress_limit,
        output,
    )
}

fn decode_bounded_envelope<'a>(
    domain: SignatureDomain,
    encoding: EnvelopeWireEncoding,
    wire: &str,
    ingress_limit: usize,
    output: &'a mut [u8],
) -> Result<DecodedEnvelope<'a>, ContractError> {
    if wire.len() > ingress_limit {
        return Err(ContractError::InputLimit);
    }
    let historical = encoding == EnvelopeWireEncoding::HistoricalServer;
    let wire = if historical {
        wire.trim_matches(ecmascript_whitespace)
    } else {
        wire
    };
    let budget = EnvelopeSigningBudget::admit(domain, wire.len())?;
    // The legacy Node reader compares the re-encoded Base64 without its
    // trailing padding. The browser instead requires the exact round trip.
    let payload = if historical {
        wire.trim_end_matches('=')
    } else {
        wire
    };
    if payload.is_empty() {
        return Err(ContractError::InvalidEncoding);
    }
    let len = base64::decode_canonical(payload, historical, output)?;
    let bytes = &mut output[..len];
    // Keep the failure cleanup safe while borrowing the success result.
    if core::str::from_utf8(bytes).is_err() {
        bytes.fill(0);
        return Err(ContractError::InvalidEncoding);
    }
    let text = core::str::from_utf8(bytes).map_err(|_| ContractError::InvalidEncoding)?;
    let text = if historical {
        text
    } else {
        text.strip_prefix('\u{feff}').unwrap_or(text)
    };
    Ok(DecodedEnvelope {
        text,
        signing_budget: budget,
    })
}

#[derive(Clone, Copy, Debug)]
pub enum SignatureValue<'a> {
    Null,
    Boolean(bool),
    Integer(i64),
    Number(f64),
    Text(&'a str),
    TextUtf16(&'a [u16]),
    Array(&'a [SignatureValue<'a>]),
    Object(&'a [(&'a str, SignatureValue<'a>)]),
    ObjectUtf16(&'a [(&'a [u16], SignatureValue<'a>)]),
}

pub type FiniteNumberFormatter = fn(f64, &mut dyn Write) -> fmt::Result;

#[derive(Clone, Copy)]
enum Text<'a> {
    Utf8(&'a str),
    Utf16(&'a [u16]),
}

impl<'a> From<&'a str> for Text<'a> {
    fn from(value: &'a str) -> Self {
        Self::Utf8(value)
    }
}

impl<'a> From<&'a [u16]> for Text<'a> {
    fn from(value: &'a [u16]) -> Self {
        Self::Utf16(value)
    }
}

impl Text<'_> {
    fn input_len(self) -> usize {
        match self {
            Self::Utf8(text) => text.len(),
            Self::Utf16(text) => text.len().saturating_mul(2),
        }
    }
}

fn compare_text(first: Text<'_>, second: Text<'_>) -> core::cmp::Ordering {
    match (first, second) {
        (Text::Utf8(first), Text::Utf8(second)) => first.encode_utf16().cmp(second.encode_utf16()),
        (Text::Utf8(first), Text::Utf16(second)) => {
            first.encode_utf16().cmp(second.iter().copied())
        }
        (Text::Utf16(first), Text::Utf8(second)) => {
            first.iter().copied().cmp(second.encode_utf16())
        }
        (Text::Utf16(first), Text::Utf16(second)) => first.cmp(second),
    }
}

struct Output<'a> {
    bytes: &'a mut [u8],
    written: usize,
    nodes: usize,
    finite_number: Option<FiniteNumberFormatter>,
}

impl Write for Output<'_> {
    fn write_str(&mut self, text: &str) -> fmt::Result {
        let end = self.written.checked_add(text.len()).ok_or(fmt::Error)?;
        self.bytes
            .get_mut(self.written..end)
            .ok_or(fmt::Error)?
            .copy_from_slice(text.as_bytes());
        self.written = end;
        Ok(())
    }
}

impl Output<'_> {
    fn quoted_character(&mut self, character: char) -> fmt::Result {
        match character {
            '"' => self.write_str("\\\""),
            '\\' => self.write_str("\\\\"),
            '\u{8}' => self.write_str("\\b"),
            '\t' => self.write_str("\\t"),
            '\n' => self.write_str("\\n"),
            '\u{c}' => self.write_str("\\f"),
            '\r' => self.write_str("\\r"),
            '\u{0}'..='\u{1f}' => write!(self, "\\u{:04x}", character as u32),
            _ => self.write_char(character),
        }
    }

    fn text(&mut self, value: Text<'_>) -> Result<(), ContractError> {
        if value.input_len() > MAX_TEXT_BYTES {
            return Err(ContractError::InputLimit);
        }
        self.write_char('"')?;
        match value {
            Text::Utf8(value) => {
                let mut start = 0;
                for (offset, byte) in value.bytes().enumerate() {
                    if matches!(byte, b'"' | b'\\' | 0..=0x1f) {
                        // ASCII escapes always lie on UTF-8 character boundaries.
                        self.write_str(&value[start..offset])?;
                        self.quoted_character(char::from(byte))?;
                        start = offset + 1;
                    }
                }
                self.write_str(&value[start..])?;
            }
            Text::Utf16(value) => {
                for character in char::decode_utf16(value.iter().copied()) {
                    match character {
                        Ok(character) => self.quoted_character(character)?,
                        Err(error) => write!(self, "\\u{:04x}", error.unpaired_surrogate())?,
                    }
                }
            }
        }
        self.write_char('"')?;
        Ok(())
    }

    fn value(&mut self, value: SignatureValue<'_>, depth: usize) -> Result<(), ContractError> {
        if depth > MAX_DEPTH || self.nodes == MAX_NODES {
            return Err(ContractError::InputLimit);
        }
        self.nodes += 1;
        match value {
            SignatureValue::Null => self.write_str("null")?,
            SignatureValue::Boolean(value) => {
                self.write_str(if value { "true" } else { "false" })?
            }
            SignatureValue::Integer(value) if value.unsigned_abs() <= policy::JS_SAFE_INTEGER => {
                write!(self, "{value}")?
            }
            SignatureValue::Integer(_) => return Err(ContractError::InvalidEncoding),
            SignatureValue::Number(value) if !value.is_finite() => self.write_str("null")?,
            SignatureValue::Number(0.0) => self.write_char('0')?,
            SignatureValue::Number(value) => {
                self.finite_number.ok_or(ContractError::UnsupportedFormat)?(value, self)?;
            }
            SignatureValue::Text(value) => self.text(value.into())?,
            SignatureValue::TextUtf16(value) => self.text(value.into())?,
            SignatureValue::Array(entries) => {
                if entries.len() > MAX_NODES - self.nodes {
                    return Err(ContractError::InputLimit);
                }
                self.write_char('[')?;
                for (index, entry) in entries.iter().enumerate() {
                    if index != 0 {
                        self.write_char(',')?;
                    }
                    self.value(*entry, depth + 1)?;
                }
                self.write_char(']')?;
            }
            SignatureValue::Object(fields) => self.object(fields, depth)?,
            SignatureValue::ObjectUtf16(fields) => self.object(fields, depth)?,
        }
        Ok(())
    }

    fn object<'a, Key: Copy + Into<Text<'a>>>(
        &mut self,
        fields: &[(Key, SignatureValue<'_>)],
        depth: usize,
    ) -> Result<(), ContractError> {
        if fields.len() > MAX_FIELDS {
            return Err(ContractError::InputLimit);
        }
        let key_bytes = fields.iter().fold(0usize, |total, (key, _)| {
            total.saturating_add((*key).into().input_len())
        });
        if key_bytes > MAX_TEXT_BYTES {
            return Err(ContractError::InputLimit);
        }
        let mut indices = [0u8; MAX_FIELDS];
        let indices = &mut indices[..fields.len()];
        for (index, slot) in indices.iter_mut().enumerate() {
            *slot = index as u8;
        }
        let key_at = |index: u8| fields[index as usize].0.into();
        indices.sort_unstable_by(|a, b| compare_text(key_at(*a), key_at(*b)));
        if indices
            .windows(2)
            .any(|pair| compare_text(key_at(pair[0]), key_at(pair[1])).is_eq())
        {
            return Err(ContractError::InvalidEncoding);
        }
        self.write_char('{')?;
        for (index, field) in indices.iter().enumerate() {
            let (key, value) = fields[*field as usize];
            if index != 0 {
                self.write_char(',')?;
            }
            self.text(key.into())?;
            self.write_char(':')?;
            self.value(value, depth + 1)?;
        }
        self.write_char('}')?;
        Ok(())
    }
}

impl From<fmt::Error> for ContractError {
    fn from(_: fmt::Error) -> Self {
        Self::OutputLimit
    }
}

pub fn write_signing_text<'a>(
    domain: SignatureDomain,
    value: SignatureValue<'_>,
    output: &'a mut [u8],
) -> Result<&'a str, ContractError> {
    write_signing_text_inner(domain, value, None, MAX_TEXT_BYTES, output)
}

pub fn write_signing_text_with_numbers<'a>(
    domain: SignatureDomain,
    value: SignatureValue<'_>,
    finite_number: FiniteNumberFormatter,
    output: &'a mut [u8],
) -> Result<&'a str, ContractError> {
    write_signing_text_inner(domain, value, Some(finite_number), MAX_TEXT_BYTES, output)
}

/// Write an unsigned canonical JSON value with the same escaping and key
/// ordering as the signed Organization records.
pub fn write_canonical_json<'a>(
    value: SignatureValue<'_>,
    output: &'a mut [u8],
) -> Result<&'a str, ContractError> {
    write_json(None, value, None, MAX_TEXT_BYTES, output)
}

/// Writes canonical bytes into caller-owned storage with the admitted envelope
/// output budget and the existing text, depth, node and field limits.
pub fn write_envelope_signing_text<'a>(
    budget: EnvelopeSigningBudget,
    value: SignatureValue<'_>,
    finite_number: FiniteNumberFormatter,
    output: &'a mut [u8],
) -> Result<&'a str, ContractError> {
    write_signing_text_inner(
        budget.domain,
        value,
        Some(finite_number),
        budget.canonical_byte_limit,
        output,
    )
}

fn write_signing_text_inner<'a>(
    domain: SignatureDomain,
    value: SignatureValue<'_>,
    finite_number: Option<FiniteNumberFormatter>,
    byte_limit: usize,
    output: &'a mut [u8],
) -> Result<&'a str, ContractError> {
    write_json(Some(domain), value, finite_number, byte_limit, output)
}

/// The existing ECMAScript-compatible JSON writer also frames Personal
/// Vault credentials and associated data without a signature prefix.
pub(crate) fn write_json_array<'a>(
    values: &[SignatureValue<'_>],
    output: &'a mut [u8],
) -> Result<&'a str, ContractError> {
    write_canonical_json(SignatureValue::Array(values), output)
}

fn write_json<'a>(
    domain: Option<SignatureDomain>,
    value: SignatureValue<'_>,
    finite_number: Option<FiniteNumberFormatter>,
    byte_limit: usize,
    output: &'a mut [u8],
) -> Result<&'a str, ContractError> {
    let capacity = output.len().min(byte_limit);
    let mut writer = Output {
        bytes: &mut output[..capacity],
        written: 0,
        nodes: 0,
        finite_number,
    };
    let result = (|| {
        if let Some(domain) = domain {
            writeln!(writer, "{}", domain.label())?;
        }
        writer.value(value, 0)
    })();
    let text = &mut writer.bytes[..writer.written];
    if let Err(error) = result {
        text.fill(0);
        return Err(error);
    }
    core::str::from_utf8(text).map_err(|_| ContractError::InvalidEncoding)
}
