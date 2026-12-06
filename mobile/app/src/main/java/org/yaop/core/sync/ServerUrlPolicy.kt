package org.yaop.core.sync

import java.net.URI

/**
 * spec/sync.md §Server URL: https for any host; plain http only for a host on the person's own
 * network (loopback, private and CGNAT ranges, local names), so a phone reaches the PC on the
 * same Wi-Fi without a certificate. Hostnames are judged by their text, never resolved.
 * network_security_config.xml allows cleartext; this is the check that keeps it to the LAN.
 */
object ServerUrlPolicy {
    private val V4 = Regex("^(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)$")
    private val LOCAL_SUFFIXES = listOf(".local", ".lan", ".internal", ".home.arpa")

    fun ok(raw: String): Boolean {
        val uri = try { URI(raw.trim()) } catch (e: Exception) { return false }
        val host = uri.host?.lowercase().orEmpty()
        if (host.isEmpty()) return false
        return when (uri.scheme?.lowercase()) {
            "https" -> true
            "http" -> ownNetworkHost(host)
            else -> false
        }
    }

    private fun ownNetworkHost(host: String): Boolean {
        if (host.startsWith("[")) return ownIpv6(host.trim('[', ']'))
        V4.matchEntire(host)?.let { m ->
            val a = m.groupValues[1].toInt()
            val b = m.groupValues[2].toInt()
            return a == 127 || a == 10 || (a == 172 && b in 16..31) || (a == 192 && b == 168) ||
                (a == 169 && b == 254) || (a == 100 && b in 64..127)
        }
        val name = host.trimEnd('.')
        if (name == "localhost" || !name.contains('.')) return true
        return LOCAL_SUFFIXES.any { name.endsWith(it) }
    }

    private fun ownIpv6(ip: String): Boolean {
        if (ip == "::1" || ip == "0:0:0:0:0:0:0:1") return true
        val first = ip.substringBefore(':').ifEmpty { "0" }.toIntOrNull(16) ?: return false
        return (first and 0xfe00) == 0xfc00 || (first and 0xffc0) == 0xfe80
    }
}
