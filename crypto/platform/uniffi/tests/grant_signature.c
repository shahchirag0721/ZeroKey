#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include "zerokey_sdk_grant.h"

int main(int argc, char **argv) {
    assert(argc == 2);
    FILE *input = NULL;
    assert(fopen_s(&input, argv[1], "rb") == 0 && input != NULL);
    static uint8_t frame[132000];
    const size_t length = fread(frame, 1, sizeof frame, input);
    assert(!ferror(input) && feof(input) && length > 4);
    assert(fclose(input) == 0);

    assert(zk_sdk_organization_grant_signature_v1(1, frame, length) == ZK_SDK_GRANT_ACCEPTED);
    assert(zk_sdk_organization_grant_signature_v1(2, frame, length) == ZK_SDK_GRANT_UNSUPPORTED);
    assert(zk_sdk_organization_grant_signature_v1(1, NULL, length) == ZK_SDK_GRANT_INVALID);
    assert(zk_sdk_organization_grant_signature_v1(1, frame, length - 1) == ZK_SDK_GRANT_INVALID);
    assert(zk_sdk_organization_grant_signature_v1(1, NULL, SIZE_MAX) == ZK_SDK_GRANT_OVER_LIMIT);
    frame[4] ^= 1;
    assert(zk_sdk_organization_grant_signature_v1(1, frame, length) == ZK_SDK_GRANT_INVALID);
    puts("PASS: six public grant signature checks through the Windows C ABI.");
    return EXIT_SUCCESS;
}
