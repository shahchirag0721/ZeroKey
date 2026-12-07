#ifndef ZEROKEY_SDK_GRANT_H
#define ZEROKEY_SDK_GRANT_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

enum zk_sdk_grant_signature_status {
    ZK_SDK_GRANT_ACCEPTED = 0,
    ZK_SDK_GRANT_UNSUPPORTED = 1,
    ZK_SDK_GRANT_INVALID = 2,
    ZK_SDK_GRANT_OVER_LIMIT = 4,
    ZK_SDK_GRANT_UNAVAILABLE = 5
};

/*
 * Available in the UniFFI library with the organization feature. Format v1
 * contains expected tenant, vault, member and issuer UTF-8 identifiers, two
 * little-endian uint64_t generations, the issuer SPKI, and the grant wire.
 * Every text or binary field has a little-endian uint32_t byte length.
 * Expected identifiers and issuer SPKI must come from trusted host state.
 * The frame must be readable and immutable for the call. Success authenticates
 * the signature and its binding. Vault access and key custody belong to the host.
 */
uint8_t zk_sdk_organization_grant_signature_v1(uint32_t abi, const uint8_t *frame, size_t length);

#ifdef __cplusplus
}
#endif
#endif
