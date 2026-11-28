package org.yaop.core.security

import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * Pure PBKDF2-HMAC-SHA256 password hashing for the local username + password lock screen.
 * Format: `pbkdf2_sha256$<iterations>$<saltHex>$<hashHex>`.
 */
object PasswordHash {

    const val MIN_PASSWORD_LENGTH = 6
    const val DEFAULT_ITERATIONS = 120_000
    private const val SALT_BYTES = 16
    private const val HASH_BITS = 256
    private const val PREFIX = "pbkdf2_sha256"

    private val random = SecureRandom()

    fun normalizeUsername(raw: String): String = raw.trim().lowercase()

    fun hash(password: String, iterations: Int = DEFAULT_ITERATIONS): String {
        require(password.length >= MIN_PASSWORD_LENGTH) { "password too short" }
        val salt = ByteArray(SALT_BYTES).also { random.nextBytes(it) }
        val derived = derive(password, salt, iterations)
        return "$PREFIX$$iterations$${salt.toHex()}$${derived.toHex()}"
    }

    fun verify(password: String, encoded: String): Boolean {
        if (password.isEmpty() || encoded.isEmpty()) return false
        val parts = encoded.split('$')
        if (parts.size != 4 || parts[0] != PREFIX) return false
        val iterations = parts[1].toIntOrNull()?.takeIf { it > 0 } ?: return false
        val salt = parts[2].fromHexOrNull() ?: return false
        val expected = parts[3].fromHexOrNull() ?: return false
        val actual = derive(password, salt, iterations)
        return MessageDigest.isEqual(actual, expected)
    }

    private fun derive(password: String, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(password.toCharArray(), salt, iterations, HASH_BITS)
        return try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }

    private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }

    private fun String.fromHexOrNull(): ByteArray? {
        if (length % 2 != 0) return null
        val out = ByteArray(length / 2)
        for (i in out.indices) {
            val hi = Character.digit(this[i * 2], 16)
            val lo = Character.digit(this[i * 2 + 1], 16)
            if (hi < 0 || lo < 0) return null
            out[i] = ((hi shl 4) or lo).toByte()
        }
        return out
    }
}
