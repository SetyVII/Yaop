package org.yaop.core.security

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PasswordHashTest {

    @Test
    fun `hash is salted and verifies right password while rejecting wrong ones`() {
        val h1 = PasswordHash.hash("secret-123", iterations = 1_000)
        val h2 = PasswordHash.hash("secret-123", iterations = 1_000)
        assertNotEquals(h1, h2)
        assertFalse(h1.contains("secret-123"))

        assertTrue(PasswordHash.verify("secret-123", h1))
        assertFalse(PasswordHash.verify("secret-124", h1))
        assertFalse(PasswordHash.verify("", h1))
        assertFalse(PasswordHash.verify("secret-123", "malformed"))
    }

    @Test
    fun `normalizeUsername trims and lowercases`() {
        assertEquals("sety", PasswordHash.normalizeUsername("  SeTy  "))
    }
}
