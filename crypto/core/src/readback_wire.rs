//! Bounded v1 ABI for the staged Personal Vault binding. Contains only local
//! scope identifiers, public metadata and encrypted envelopes.

use crate::{
    envelope::{RootWrapMetadata, WrapPurpose, WrappedKey},
    migration::{PersonalProfileReadback, ReadbackPolicy, VaultProfileMetadata},
    operation::{OperationTicket, VaultScope},
    policy::ArgonWorkFactors,
    resource::ContractError,
};

pub const READBACK_ABI_VERSION: u32 = 1;
pub const READBACK_FRAME_CAPACITY: usize = 2048;

#[derive(Clone, Copy)]
pub enum ReadbackPhase {
    CheckMetadata,
    Finish { authenticated_root_matches: bool },
}

impl ReadbackPhase {
    pub const fn from_wire(value: u32) -> Result<Self, ContractError> {
        match value {
            0 => Ok(Self::CheckMetadata),
            1 | 2 => Ok(Self::Finish {
                authenticated_root_matches: value == 1,
            }),
            _ => Err(ContractError::UnsupportedFormat),
        }
    }
}

/// Encode the frozen v1 ABI for native or foreign clients. Accept only the
/// ASCII account identifiers that the existing browser binding can represent.
/// Partial output is cleared if the request cannot be written into the cap.
pub fn encode_readback_frame<'out>(
    policy: ReadbackPolicy,
    prepared: OperationTicket<'_>,
    current: OperationTicket<'_>,
    cancelled: bool,
    expected: VaultProfileMetadata<'_>,
    actual: VaultProfileMetadata<'_>,
    output: &'out mut [u8],
) -> Result<&'out [u8], ContractError> {
    let size = output.len().min(READBACK_FRAME_CAPACITY);
    let mut writer = Writer {
        buffer: &mut output[..size],
        used: 0,
    };
    let result = (|| {
        expected.validate()?;
        actual.validate()?;
        writer.u32(match policy {
            ReadbackPolicy::Exact => 0,
            ReadbackPolicy::RecoveryWithLegacyGeneration => 1,
        })?;
        writer.ticket(prepared)?;
        writer.ticket(current)?;
        writer.u32(u32::from(cancelled))?;
        writer.profile(expected)?;
        writer.profile(actual)
    })();
    if let Err(error) = result {
        writer.buffer[..writer.used].fill(0);
        return Err(error);
    }
    Ok(&writer.buffer[..writer.used])
}

struct Writer<'a> {
    buffer: &'a mut [u8],
    used: usize,
}

impl Writer<'_> {
    fn write(&mut self, value: &[u8]) -> Result<(), ContractError> {
        let end = self
            .used
            .checked_add(value.len())
            .ok_or(ContractError::OutputLimit)?;
        self.buffer
            .get_mut(self.used..end)
            .ok_or(ContractError::OutputLimit)?
            .copy_from_slice(value);
        self.used = end;
        Ok(())
    }

    fn u32(&mut self, value: u32) -> Result<(), ContractError> {
        self.write(&value.to_le_bytes())
    }

    fn u64(&mut self, value: u64) -> Result<(), ContractError> {
        self.write(&value.to_le_bytes())
    }

    fn text(&mut self, value: &str) -> Result<(), ContractError> {
        self.u32(u32::try_from(value.len()).map_err(|_| ContractError::OutputLimit)?)?;
        self.write(value.as_bytes())
    }

    fn ticket(&mut self, ticket: OperationTicket<'_>) -> Result<(), ContractError> {
        let (account, epoch, operation) = ticket
            .personal_parts()
            .ok_or(ContractError::ScopeMismatch)?;
        if !account.bytes().all(|byte| (0x20..=0x7e).contains(&byte)) {
            return Err(ContractError::InvalidEncoding);
        }
        self.text(account)?;
        self.u64(epoch)?;
        self.u64(operation)
    }

    fn work(&mut self, work: ArgonWorkFactors) -> Result<(), ContractError> {
        self.u32(work.memory_kib)?;
        self.u32(work.iterations)?;
        self.u32(work.parallelism)
    }

    fn wrap(&mut self, wrap: WrappedKey<'_>) -> Result<(), ContractError> {
        self.text(wrap.ciphertext)?;
        self.text(wrap.nonce)
    }

    fn profile(&mut self, profile: VaultProfileMetadata<'_>) -> Result<(), ContractError> {
        self.text(profile.algorithm)?;
        self.text(profile.salt)?;
        self.work(profile.work)?;
        self.u64(profile.revision)?;
        self.u32(u32::from(profile.root_generation.is_some()))?;
        if let Some(value) = profile.root_generation {
            self.u64(value)?;
        }
        self.wrap(profile.master)?;
        self.wrap(profile.recovery)?;
        for wrap in [profile.master_profile, profile.recovery_profile] {
            self.u32(u32::from(wrap.is_some()))?;
            if let Some(wrap) = wrap {
                self.u32(wrap.version)?;
                self.u32(match wrap.purpose {
                    WrapPurpose::Master => 0,
                    WrapPurpose::Recovery => 1,
                })?;
                self.text(wrap.algorithm)?;
                self.text(wrap.salt)?;
                self.work(wrap.work)?;
                self.u64(wrap.generation)?;
            }
        }
        Ok(())
    }
}

/// Neither phase changes state or publishes a key. The caller retains an
/// immutable profile snapshot, authenticates it locally and checks again
/// with the current scope before handing the result to the application.
pub fn check_readback_frame(frame: &[u8], phase: ReadbackPhase) -> Result<(), ContractError> {
    if frame.len() > READBACK_FRAME_CAPACITY {
        return Err(ContractError::InputLimit);
    }
    let mut input = Reader(frame);
    let policy = match input.u32()? {
        0 => ReadbackPolicy::Exact,
        1 => ReadbackPolicy::RecoveryWithLegacyGeneration,
        _ => return Err(ContractError::UnsupportedFormat),
    };
    let prepared = input.ticket()?;
    let current = input.ticket()?;
    let cancelled = input.flag()?;
    let expected = input.profile()?;
    let actual = input.profile()?;
    if !input.0.is_empty() {
        return Err(ContractError::InvalidEncoding);
    }
    let pending = PersonalProfileReadback::prepare(prepared, expected, policy)?
        .check_metadata(current, cancelled, actual)?;
    if let ReadbackPhase::Finish {
        authenticated_root_matches,
    } = phase
    {
        pending.complete(current, cancelled, authenticated_root_matches)?;
    }
    Ok(())
}

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, length: usize) -> Result<&'a [u8], ContractError> {
        let (head, tail) = self
            .0
            .split_at_checked(length)
            .ok_or(ContractError::InvalidEncoding)?;
        self.0 = tail;
        Ok(head)
    }

    fn u32(&mut self) -> Result<u32, ContractError> {
        Ok(u32::from_le_bytes(
            self.take(4)?
                .try_into()
                .map_err(|_| ContractError::InvalidEncoding)?,
        ))
    }

    fn u64(&mut self) -> Result<u64, ContractError> {
        Ok(u64::from_le_bytes(
            self.take(8)?
                .try_into()
                .map_err(|_| ContractError::InvalidEncoding)?,
        ))
    }

    fn text(&mut self) -> Result<&'a str, ContractError> {
        let length = self.u32()? as usize;
        core::str::from_utf8(self.take(length)?).map_err(|_| ContractError::InvalidEncoding)
    }

    fn flag(&mut self) -> Result<bool, ContractError> {
        match self.u32()? {
            0 => Ok(false),
            1 => Ok(true),
            _ => Err(ContractError::InvalidEncoding),
        }
    }

    fn optional<V>(
        &mut self,
        read: impl FnOnce(&mut Self) -> Result<V, ContractError>,
    ) -> Result<Option<V>, ContractError> {
        if self.flag()? {
            read(self).map(Some)
        } else {
            Ok(None)
        }
    }

    fn ticket(&mut self) -> Result<OperationTicket<'a>, ContractError> {
        let account = self.text()?;
        OperationTicket::capture(VaultScope::Personal { account }, self.u64()?, self.u64()?)
    }

    fn work(&mut self) -> Result<ArgonWorkFactors, ContractError> {
        Ok(ArgonWorkFactors {
            memory_kib: self.u32()?,
            iterations: self.u32()?,
            parallelism: self.u32()?,
        })
    }

    fn wrap(&mut self) -> Result<WrappedKey<'a>, ContractError> {
        Ok(WrappedKey {
            ciphertext: self.text()?,
            nonce: self.text()?,
        })
    }

    fn root(&mut self) -> Result<RootWrapMetadata<'a>, ContractError> {
        Ok(RootWrapMetadata {
            version: self.u32()?,
            purpose: match self.u32()? {
                0 => WrapPurpose::Master,
                1 => WrapPurpose::Recovery,
                _ => return Err(ContractError::UnsupportedFormat),
            },
            algorithm: self.text()?,
            salt: self.text()?,
            work: self.work()?,
            generation: self.u64()?,
        })
    }

    fn profile(&mut self) -> Result<VaultProfileMetadata<'a>, ContractError> {
        Ok(VaultProfileMetadata {
            algorithm: self.text()?,
            salt: self.text()?,
            work: self.work()?,
            revision: self.u64()?,
            root_generation: self.optional(Self::u64)?,
            master: self.wrap()?,
            recovery: self.wrap()?,
            master_profile: self.optional(Self::root)?,
            recovery_profile: self.optional(Self::root)?,
        })
    }
}
