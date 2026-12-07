import java.io.File
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import uniffi.zerokey_sdk_uniffi.OrganizationGrantSignature
import uniffi.zerokey_sdk_uniffi.grantSignatureAbiVersion
import uniffi.zerokey_sdk_uniffi.grantSignatureFrameCapacity

private fun send(handle: OrganizationGrantSignature, bytes: ByteArray) {
    for (offset in bytes.indices step 8) {
        var word = 0uL
        for (index in 0 until minOf(8, bytes.size - offset)) {
            word = word or (bytes[offset + index].toUByte().toULong() shl (index * 8))
        }
        check(handle.appendWord(offset.toUInt(), word) == 0.toUByte())
    }
}

fun main(args: Array<String>) {
    val fixture = File(args.single())
    check(fixture.length() in 5L..grantSignatureFrameCapacity().toLong())
    val bytes = fixture.readBytes()
    val abi = grantSignatureAbiVersion()
    check(abi == 1u)
    check(runCatching { OrganizationGrantSignature(UInt.MAX_VALUE) }.isFailure)

    val handle = OrganizationGrantSignature(bytes.size.toUInt())
    handle.use {
        check(it.verify(abi) == 2.toUByte())
        send(it, bytes)
        check(it.appendWord(0u, 0uL) == 2.toUByte())
        check(it.verify(abi) == 0.toUByte())
        check(it.verify(abi + 1u) == 1.toUByte())
        val workers = Executors.newFixedThreadPool(2)
        try {
            val verification = Callable { it.verify(abi) }
            val parallel = workers.invokeAll(listOf(verification, verification))
            check(parallel.all { result -> result.get() == 0.toUByte() })
        } finally {
            workers.shutdown()
        }
    }
    check(runCatching { handle.verify(abi) }.isFailure)

    bytes[4] = (bytes[4].toInt() xor 1).toByte()
    OrganizationGrantSignature(bytes.size.toUInt()).use {
        send(it, bytes)
        check(it.verify(abi) == 2.toUByte())
    }
    println("PASS: nine public grant signature checks using the generated Kotlin bindings on Windows.")
}
