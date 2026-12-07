"""Full-cost, synthetic Argon2id comparison using libargon2's context API."""

import json
import sys
from pathlib import Path
from time import perf_counter, process_time

sys.path.insert(0, str(Path(sys.argv[1]).resolve() / 'python'))
from argon2.low_level import Type, core, error_to_str, ffi, lib


def digest(password, salt, *, memory=65536, iterations=3, lanes=1, ad=b'', secret=b''):
    output = ffi.new('uint8_t[]', 32)
    password_buffer = ffi.new('uint8_t[]', password)
    salt_buffer = ffi.new('uint8_t[]', salt)
    ad_buffer = ffi.new('uint8_t[]', ad)
    secret_buffer = ffi.new('uint8_t[]', secret)
    context = ffi.new('argon2_context *', {
        'out': output, 'outlen': 32,
        'pwd': password_buffer, 'pwdlen': len(password),
        'salt': salt_buffer, 'saltlen': len(salt),
        'ad': ad_buffer, 'adlen': len(ad),
        'secret': secret_buffer, 'secretlen': len(secret),
        'm_cost': memory, 't_cost': iterations, 'lanes': lanes, 'threads': lanes,
        'version': 19, 'flags': lib.ARGON2_FLAG_CLEAR_PASSWORD | lib.ARGON2_FLAG_CLEAR_SECRET,
    })
    status = core(context, Type.ID.value)
    if status != lib.ARGON2_OK:
        raise RuntimeError(error_to_str(status))
    return bytes(ffi.buffer(output)).hex()


assert digest(bytes([1] * 32), bytes([2] * 16), memory=32, lanes=4,
              ad=bytes([4] * 12), secret=bytes([3] * 8)) == (
                  '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659')
password = '  ZeroKey synthetic α𐐷 passphrase  '.encode('utf-8')
salt = bytes.fromhex('000102030405060708090a0b0c0d0eff')
for ad in (b'', b'zerokey:root-key-wrap:v1:master'):
    samples = []
    for _ in range(4):
        start, cpu_start = perf_counter(), process_time()
        tag = digest(password, salt, ad=ad)
        samples.append({'wallMs': round((perf_counter() - start) * 1000),
                        'cpuMs': round((process_time() - cpu_start) * 1000)})
    print(json.dumps({'provider': 'argon2-cffi', 'rfc': 'pass', 'associatedData': bool(ad),
                      'syntheticTag': tag, 'firstFullCost': samples[0], 'warm': samples[1:]}))
