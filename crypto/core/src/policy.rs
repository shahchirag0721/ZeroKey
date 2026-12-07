use crate::generated_policy_v1 as generated;

pub use generated::{JS_SAFE_INTEGER, KIT_CONTEXT, MASTER_WRAP_CONTEXT, RECOVERY_WRAP_CONTEXT};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ArgonWorkFactors {
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
}

impl ArgonWorkFactors {
    pub const VAULT_WRAP: Self = generated::VAULT_WRAP;
    pub const IDENTITY_PROOF: Self = generated::IDENTITY_PROOF;
    pub const BACKUP_V1: Self = generated::BACKUP_V1;
    pub const MASTER_UPGRADE: Self = generated::MASTER_UPGRADE;

    pub fn browser_supported(self) -> bool {
        generated::admits_browser_profile(self)
    }
}
