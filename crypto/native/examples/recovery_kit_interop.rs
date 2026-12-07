//! Synthetic browser and historical V1 interoperability fixture.

use std::{
    cell::Cell,
    env, fs,
    future::Future,
    task::{Context, Poll, Waker},
    time::Instant,
};

use zerokey_crypto_core::sdk::v1::{
    ContractError, OperationTicket, RecoveryKitV1Frame, RecoveryKitWriteKeys, VaultScope,
    WorkflowError, open_recovery_kit_v1, seal_recovery_kit_v1,
};
use zerokey_sdk_native::{NativeError, NativeKitReader, NativeKitWriter};

const ACCOUNT: &str = "AK-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA";
const CANONICAL_ACCOUNT: &str = "AKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const RECOVERY: &str = "AAAAAA-BBBBBB-CCCCCC-DDDDDD";
const PASSPHRASE: &str = " marigold correct glacier orchard — 🗝\u{fe0f} ";

fn run<T>(future: impl Future<Output = T>) -> T {
    let mut future = std::pin::pin!(future);
    match future
        .as_mut()
        .poll(&mut Context::from_waker(Waker::noop()))
    {
        Poll::Ready(result) => result,
        Poll::Pending => panic!("the native fixture provider must complete synchronously"),
    }
}

fn main() {
    let mut args = env::args_os().skip(1);
    let browser = fs::read(args.next().expect("browser fixture path")).unwrap();
    let historical = fs::read(args.next().expect("historical fixture path")).unwrap();
    let output = args.next().expect("native output path");
    assert!(args.next().is_none());

    let personal = VaultScope::Personal {
        account: "synthetic-recovery-kit",
    };
    let operation = OperationTicket::capture(personal, 1, 1).unwrap();
    let retired = OperationTicket::capture(personal, 2, 1).unwrap();
    let foreign = OperationTicket::capture(
        VaultScope::Organization {
            account: "synthetic-recovery-kit",
            tenant: "test-tenant",
            vault: "test-vault",
        },
        1,
        1,
    )
    .unwrap();
    let active = || (operation, false);
    let keys = || RecoveryKitWriteKeys {
        account_key: ACCOUNT,
        recovery_key: "\u{feff}aaaaaa-bbbbbb-cccccc-dddddd\u{2028}",
    };

    assert!(matches!(
        NativeKitWriter::new("short"),
        Err(NativeError::Contract(ContractError::InvalidEncoding))
    ));
    let mut writer = NativeKitWriter::new(PASSPHRASE).unwrap();
    assert!(matches!(
        run(seal_recovery_kit_v1(
            &mut writer,
            operation,
            active,
            RecoveryKitWriteKeys {
                account_key: ACCOUNT,
                recovery_key: "historical plain recovery key",
            }
        )),
        Err(WorkflowError::Provider(NativeError::Contract(
            ContractError::InvalidEncoding
        )))
    ));
    assert!(matches!(
        run(seal_recovery_kit_v1(
            &mut writer,
            operation,
            || (operation, true),
            keys()
        )),
        Err(WorkflowError::Contract(ContractError::Cancelled))
    ));
    assert!(matches!(
        run(seal_recovery_kit_v1(
            &mut writer,
            foreign,
            || (foreign, false),
            keys()
        )),
        Err(WorkflowError::Contract(ContractError::ScopeMismatch))
    ));

    let start = Instant::now();
    let sealed = run(seal_recovery_kit_v1(&mut writer, operation, active, keys())).unwrap();
    let native_seal_ms = start.elapsed().as_secs_f64() * 1000.0;
    let second = run(seal_recovery_kit_v1(&mut writer, operation, active, keys())).unwrap();
    let header = RecoveryKitV1Frame::parse(&sealed).unwrap().header();
    let second_header = RecoveryKitV1Frame::parse(&second).unwrap().header();
    assert_ne!(header.salt(), second_header.salt());
    assert_ne!(header.nonce(), second_header.nonce());

    let current_calls = Cell::new(0);
    let retire_after_seal = || {
        let calls = current_calls.get();
        current_calls.set(calls + 1);
        (if calls == 0 { operation } else { retired }, false)
    };
    assert!(matches!(
        run(seal_recovery_kit_v1(
            &mut writer,
            operation,
            retire_after_seal,
            keys()
        )),
        Err(WorkflowError::Contract(ContractError::RevisionConflict))
    ));
    assert_eq!(current_calls.get(), 2);

    let mut reader = NativeKitReader::new(PASSPHRASE).unwrap();
    let mut openings = [0.0; 3];
    for (container, elapsed) in [browser.as_slice(), historical.as_slice(), &sealed]
        .into_iter()
        .zip(&mut openings)
    {
        let start = Instant::now();
        let opened = run(open_recovery_kit_v1(
            &mut reader,
            operation,
            active,
            container,
        ))
        .unwrap();
        *elapsed = start.elapsed().as_secs_f64() * 1000.0;
        assert_eq!(opened.account_key(), CANONICAL_ACCOUNT);
        assert_eq!(opened.recovery_key(), RECOVERY);
    }
    let mut wrong = NativeKitReader::new("an independent incorrect passphrase").unwrap();
    assert!(matches!(
        run(open_recovery_kit_v1(&mut wrong, operation, active, &sealed)),
        Err(WorkflowError::Provider(NativeError::Authentication))
    ));

    fs::write(output, sealed).unwrap();
    println!(
        "{{\"nativeSealMs\":{native_seal_ms:.1},\"browserToNativeMs\":{:.1},\"historicalToNativeMs\":{:.1},\"nativeRoundTripMs\":{:.1}}}",
        openings[0], openings[1], openings[2]
    );
}
