package org.yaop.core.crypto

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SafeAssetIdTest {
    @Test
    fun acceptsGeneratedIds() {
        listOf("0b3e4c1a-9f2d-4e8b-a1c2-3d4e5f6a7b8c", "asset-img", "a1", "A_b-9")
            .forEach { assertTrue(it, isSafeAssetId(it)) }
    }

    @Test
    fun refusesIdsThatCouldLeaveTheMediaDir() {
        listOf("", "../../shared_prefs/x", "a/b", "a\\b", "..", ".hidden", "a b", "a:b", "x.jpg", "a\u0000b", "a".repeat(129))
            .forEach { assertFalse(it, isSafeAssetId(it)) }
    }
}
