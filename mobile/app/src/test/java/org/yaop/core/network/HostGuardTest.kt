package org.yaop.core.network

import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class HostGuardTest {

    @Test
    fun blocksLocalNetworkHosts() {
        listOf(
            "localhost", "printer.local", "metadata.google.internal", "127.0.0.1", "10.1.2.3",
            "172.16.0.1", "192.168.1.1", "100.64.0.1", "169.254.169.254", "0.0.0.0",
            "224.0.0.1", "::1", "[::1]", "::", "fd00::1", "fe80::1", "::ffff:192.168.1.1",
        ).forEach { assertTrue(it, HostGuard.isBlockedHostName(it)) }
    }

    @Test
    fun allowsPublicHosts() {
        listOf("example.com", "8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111")
            .forEach { assertFalse(it, HostGuard.isBlockedHostName(it)) }
    }

    @Test
    fun refusesToOpenLocalUrls() {
        listOf("http://127.0.0.1/", "https://192.168.1.1/admin", "http://localhost:8080/", "ftp://example.com/")
            .forEach { url -> assertThrows(url, IOException::class.java) { HostGuard.openGuardedConnection(url) } }
    }
}
