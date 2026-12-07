#ifndef ZEROKEY_SDK_H
#define ZEROKEY_SDK_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

enum zk_sdk_readback_status {
    ZK_SDK_ACCEPTED = 0,
    ZK_SDK_UNSUPPORTED = 1,
    ZK_SDK_INVALID = 2,
    ZK_SDK_RETIRED = 3,
    ZK_SDK_OVER_LIMIT = 4
};

enum zk_sdk_readback_phase {
    ZK_SDK_CHECK_METADATA = 0,
    ZK_SDK_LOCAL_ROOT_MATCH = 1,
    ZK_SDK_LOCAL_ROOT_MISMATCH = 2
};

uint32_t zk_sdk_readback_version(void);
size_t zk_sdk_readback_capacity(void);

/*
 * Only encrypted readback metadata belongs here. A non-null frame of an
 * admitted length must remain readable and immutable for the entire call.
 * The host is responsible for authenticating the root and for account scope.
 */
uint8_t zk_sdk_readback_check(uint32_t abi_version, uint8_t phase,
                              const uint8_t *frame, size_t length);

#ifdef __cplusplus
}
#endif
#endif
