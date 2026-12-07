use std::{
    cell::Cell,
    future::{Future, ready},
    pin::pin,
    task::{Context, Poll, Waker},
};
use zerokey_crypto_core::sdk::v1::{
    Argon2idProfile, ArgonWorkFactors, AuthProofProvider, KdfInput, RootCredentials,
    derive_password_proof,
};
use zerokey_crypto_core::{
    operation::{OperationTicket, VaultScope},
    resource::ContractError,
};

fn finish<F: Future>(future: F) -> F::Output {
    let mut future = pin!(future);
    match future
        .as_mut()
        .poll(&mut Context::from_waker(Waker::noop()))
    {
        Poll::Ready(result) => result,
        Poll::Pending => panic!("Synthetic provider must be ready"),
    }
}

struct ProviderHandle<'a>(&'a Cell<u32>);

impl Drop for ProviderHandle<'_> {
    fn drop(&mut self) {
        self.0.set(self.0.get() + 1);
    }
}

#[test]
fn native_unlock_retires_an_inflight_handle_before_publication() {
    let account = VaultScope::Personal { account: "fixture" };
    let active = OperationTicket::capture(account, 1, 1).unwrap();
    let retired = OperationTicket::capture(account, 2, 1).unwrap();
    let scope = Cell::new(active);
    let releases = Cell::new(0);
    let result = finish(active.run_guarded(
        || (scope.get(), false),
        || {
            scope.set(retired);
            ready(Ok(ProviderHandle(&releases)))
        },
    ));
    assert!(matches!(result, Err(ContractError::RevisionConflict)));
    assert_eq!(releases.get(), 1);
}

#[test]
fn native_grant_work_cannot_dispatch_after_tenant_switch() {
    let original = OperationTicket::capture(
        VaultScope::Organization {
            account: "fixture",
            tenant: "first",
            vault: "vault",
        },
        1,
        1,
    )
    .unwrap();
    let current = OperationTicket::capture(
        VaultScope::Organization {
            account: "fixture",
            tenant: "second",
            vault: "vault",
        },
        1,
        1,
    )
    .unwrap();
    let result = finish(original.run_guarded(
        || (current, false),
        || -> std::future::Ready<Result<(), ContractError>> {
            panic!("Retired grant provider was dispatched")
        },
    ));
    assert_eq!(result, Err(ContractError::ScopeMismatch));
}

#[test]
fn cancelled_proof_future_clears_owned_working_buffer() {
    struct PendingProvider;

    impl AuthProofProvider for PendingProvider {
        type Proof = ();
        type Error = ();

        fn derive_password_proof(
            &mut self,
            _: Argon2idProfile,
            input: KdfInput<'_>,
        ) -> impl Future<Output = Result<(), ()>> {
            assert_eq!(input.password, b"synthetic-password");
            core::future::pending()
        }
    }

    let ticket =
        OperationTicket::capture(VaultScope::Personal { account: "fixture" }, 1, 1).unwrap();
    for poll_once in [false, true] {
        let mut scratch = [0xaa; 128];
        let mut provider = PendingProvider;
        {
            let mut future = pin!(derive_password_proof(
                &mut provider,
                ticket,
                || (ticket, false),
                ArgonWorkFactors::IDENTITY_PROOF,
                "AAAAAAAAAAAAAAAAAAAAAA==",
                RootCredentials::Master {
                    passphrase: "synthetic-password",
                    account_key: None
                },
                &mut scratch,
            ));
            if poll_once {
                assert!(
                    future
                        .as_mut()
                        .poll(&mut Context::from_waker(Waker::noop()))
                        .is_pending()
                );
            }
        }
        assert_eq!(scratch, [0; 128]);
    }
}
