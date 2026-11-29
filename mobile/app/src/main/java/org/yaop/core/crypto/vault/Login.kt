package org.yaop.core.crypto.vault

import org.bouncycastle.crypto.generators.Argon2BytesGenerator
import org.bouncycastle.crypto.params.Argon2Parameters

/**
 * Username + password sign-in (spec/auth.md). The password only authenticates to the server; the
 * VK still arrives sealed by an enrolled device ([Pairing] construction) or typed as the phrase.
 * Vectors: spec/fixtures/auth/login.json. Go reference: server/internal/simclient/login.go.
 */
object Login {

    const val LOGIN_SALT = "yaop-login/1"
    const val SALT_BYTES = 16

    data class Kdf(val alg: String = "argon2id", val m: Int = 65536, val t: Int = 3, val p: Int = 1)

    val DEFAULT_KDF = Kdf()

    /** Refuses parameters a malicious server could use to make the password cheap to guess. */
    fun kdfOk(k: Kdf): Boolean =
        k.alg == "argon2id" && k.m >= DEFAULT_KDF.m && k.t >= DEFAULT_KDF.t && k.p == 1

    /** ASCII-lowercased username, or null when it does not match `[a-z0-9._-]{3,32}`. */
    fun normalizeUsername(input: String): String? {
        val lower = asciiLower(input)
        return if (Regex("^[a-z0-9._-]{3,32}$").matches(lower)) lower else null
    }

    /** ≥ 16 code points, ≥ 6 distinct, and it must not contain the username. */
    fun passwordOk(password: String, username: String): Boolean {
        val points = password.codePoints().toArray()
        if (points.size < 16 || points.toSet().size < 6) return false
        return username.isEmpty() || !asciiLower(password).contains(username)
    }

    /** 9 random bytes → 6 BIP39 words joined with "-" (the first 66 bits, 11 per word). */
    fun passphrase(random: ByteArray, words: List<String>): String {
        require(random.size == 9) { "passphrase needs 9 random bytes" }
        return (0 until 6).joinToString("-") { i ->
            var index = 0
            for (k in 0 until 11) {
                val bit = i * 11 + k
                if ((random[bit / 8].toInt() shr (7 - bit % 8)) and 1 == 1) index = index or (1 shl (10 - k))
            }
            words[index]
        }
    }

    /** Argon2id(password, salt) with the account parameters (64 MiB). */
    fun stretch(password: String, salt: ByteArray, kdf: Kdf): ByteArray {
        require(kdfOk(kdf)) { "weak or unknown kdf $kdf" }
        require(salt.size == SALT_BYTES) { "salt must be 16 bytes" }
        val params = Argon2Parameters.Builder(Argon2Parameters.ARGON2_id)
            .withVersion(Argon2Parameters.ARGON2_VERSION_13)
            .withMemoryAsKB(kdf.m)
            .withIterations(kdf.t)
            .withParallelism(kdf.p)
            .withSalt(salt)
            .build()
        val out = ByteArray(32)
        Argon2BytesGenerator().apply { init(params) }.generateBytes(password.toByteArray(Charsets.UTF_8), out)
        return out
    }

    /** The 64-hex auth_key the server verifies. */
    fun authKey(stretched: ByteArray): String =
        hex(Hkdf.derive(stretched, LOGIN_SALT.toByteArray(Charsets.UTF_8), "auth".toByteArray(Charsets.UTF_8), 32))

    /** Proves to the server that the device typed the phrase (vault subkey "login"). */
    fun recoveryKey(vk: ByteArray): String = hex(Hkdf.subkey(vk, "login"))

    private fun asciiLower(s: String): String =
        buildString(s.length) { for (c in s) append(if (c in 'A'..'Z') c + ('a' - 'A') else c) }

    internal fun hex(bytes: ByteArray): String = buildString(bytes.size * 2) {
        for (b in bytes) {
            append("0123456789abcdef"[(b.toInt() shr 4) and 0xF])
            append("0123456789abcdef"[b.toInt() and 0xF])
        }
    }
}
