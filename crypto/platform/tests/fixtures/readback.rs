use core::{
    cell::Cell,
    future::{Future, ready},
    pin::pin,
    task::{Context, Poll, Waker},
};
use zerokey_crypto_core::sdk::v1::{
    ArgonWorkFactors, ContractError, OperationTicket, PersonalProfileReadback,
    READBACK_ABI_VERSION, READBACK_FRAME_CAPACITY, ReadbackPolicy, RootReadbackProvider,
    VaultProfileMetadata, VaultScope, WrappedKey, encode_readback_frame,
};
use zerokey_sdk_platform::{
    ReadbackFrame, Status, zk_sdk_readback_capacity, zk_sdk_readback_check, zk_sdk_readback_version,
};

const SALT: &str = "AAAAAAAAAAAAAAAAAAAAAA==";
const WRAP: WrappedKey<'static> = WrappedKey {
    ciphertext: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    nonce: "AAAAAAAAAAAAAAAA",
};

fn check(abi: u32, phase: u8, frame: &[u8]) -> u8 {
    // The borrowed frame stays readable and immutable during this call.
    unsafe { zk_sdk_readback_check(abi, phase, frame.as_ptr(), frame.len()) }
}

struct FixtureVerifier<'a> {
    invoked: &'a Cell<bool>,
    result: Result<bool, ContractError>,
}

impl RootReadbackProvider for FixtureVerifier<'_> {
    type Error = ContractError;

    fn verify_root(
        &mut self,
        _: &VaultProfileMetadata<'_>,
    ) -> impl Future<Output = Result<bool, Self::Error>> {
        self.invoked.set(true);
        ready(self.result)
    }
}

pub fn exercise() -> u32 {
    let mut checks = 0;
    macro_rules! verify {
        ($actual:expr, $expected:expr) => {{
            assert_eq!($actual, $expected);
            checks += 1;
        }};
    }
    let profile = VaultProfileMetadata {
        algorithm: "argon2id",
        salt: SALT,
        work: ArgonWorkFactors {
            memory_kib: 32768,
            iterations: 3,
            parallelism: 1,
        },
        revision: 42,
        root_generation: None,
        master: WRAP,
        recovery: WRAP,
        master_profile: None,
        recovery_profile: None,
    };
    let scope = VaultScope::Personal {
        account: "synthetic-native-account",
    };
    let ticket = OperationTicket::capture(scope, 4, 5).unwrap();
    let stale = OperationTicket::capture(scope, 4, 6).unwrap();
    let wrong = OperationTicket::capture(
        VaultScope::Personal {
            account: "different-account",
        },
        4,
        5,
    )
    .unwrap();
    let policy = ReadbackPolicy::Exact;
    let mut bytes = [0; READBACK_FRAME_CAPACITY];
    let frame =
        encode_readback_frame(policy, ticket, ticket, false, profile, profile, &mut bytes).unwrap();
    verify!(zk_sdk_readback_version(), READBACK_ABI_VERSION);
    verify!(zk_sdk_readback_capacity(), READBACK_FRAME_CAPACITY);
    verify!(check(1, 0, frame), Status::Accepted as u8);
    verify!(check(1, 1, frame), Status::Accepted as u8);
    verify!(check(1, 2, frame), Status::Invalid as u8);
    verify!(check(2, 0, frame), Status::Unsupported as u8);
    verify!(check(1, 3, frame), Status::Unsupported as u8);
    verify!(
        check(1, 0, &frame[..frame.len() - 1]),
        Status::Invalid as u8
    );
    // Only rejected lengths are used with null, so no foreign memory is read.
    verify!(
        unsafe { zk_sdk_readback_check(1, 0, core::ptr::null(), 1) },
        Status::Invalid as u8
    );
    verify!(
        unsafe { zk_sdk_readback_check(1, 0, core::ptr::null(), usize::MAX) },
        Status::OverLimit as u8
    );

    let mut ingress = ReadbackFrame::new(frame.len()).unwrap();
    verify!(ingress.check(1, 0), Status::Invalid);
    verify!(ingress.append_word(1, 0), Status::Invalid);
    for (index, chunk) in frame.chunks(8).enumerate() {
        let mut word = [0; 8];
        word[..chunk.len()].copy_from_slice(chunk);
        assert_eq!(
            ingress.append_word(index * 8, u64::from_le_bytes(word)),
            Status::Accepted
        );
    }
    verify!(ingress.append_word(frame.len(), 0), Status::Invalid);
    verify!(ingress.check(1, 1), Status::Accepted);
    verify!(
        ReadbackFrame::new(usize::MAX).err(),
        Some(Status::OverLimit)
    );
    let mut tail = ReadbackFrame::new(1).unwrap();
    verify!(tail.append_word(0, 256), Status::Invalid);
    verify!(tail.append_word(0, 0), Status::Accepted);
    verify!(tail.check(1, 0), Status::Invalid);

    for (current, cancelled) in [(stale, false), (wrong, false), (ticket, true)] {
        let frame = encode_readback_frame(
            policy, ticket, current, cancelled, profile, profile, &mut bytes,
        )
        .unwrap();
        verify!(check(1, 0, frame), Status::Retired as u8);
    }
    let mut small = [0x5a; 8];
    verify!(
        encode_readback_frame(policy, ticket, ticket, false, profile, profile, &mut small),
        Err(ContractError::OutputLimit)
    );
    verify!(small, [0; 8]);
    for (retired, provider_result, expected) in [
        (false, Ok(true), Ok(profile)),
        (
            false,
            Err(ContractError::InvalidProfile),
            Err(ContractError::InvalidProfile),
        ),
        (true, Ok(true), Err(ContractError::Cancelled)),
        (
            true,
            Err(ContractError::InvalidProfile),
            Err(ContractError::Cancelled),
        ),
    ] {
        let invoked = Cell::new(false);
        let mut provider = FixtureVerifier {
            invoked: &invoked,
            result: provider_result,
        };
        let pending = PersonalProfileReadback::prepare(ticket, profile, policy).unwrap();
        let mut future = pin!(pending.verify_with(
            profile,
            || (ticket, retired && invoked.get()),
            &mut provider
        ));
        verify!(
            future
                .as_mut()
                .poll(&mut Context::from_waker(Waker::noop())),
            Poll::Ready(expected)
        );
        assert!(invoked.get());
    }
    checks
}
