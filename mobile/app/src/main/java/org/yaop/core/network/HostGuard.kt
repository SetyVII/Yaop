package org.yaop.core.network

import java.io.IOException
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URL
import java.util.Locale

/**
 * SSRF guard for link previews (same rules as server/internal/api/linkpreview_fetch.go):
 * a saved link must never make the phone read its own network. Loopback, private, CGNAT,
 * link-local, multicast, unspecified and local-only names are refused, and every redirect
 * hop goes through [openGuardedConnection] again.
 */
internal object HostGuard {

    fun isBlockedAddress(addr: InetAddress): Boolean {
        if (addr.isLoopbackAddress || addr.isAnyLocalAddress || addr.isLinkLocalAddress ||
            addr.isSiteLocalAddress || addr.isMulticastAddress
        ) return true
        val b = addr.address
        return when (addr) {
            is Inet4Address -> isBlockedV4(b, 0)
            is Inet6Address -> {
                val mapped = b.take(10).all { it == 0.toByte() } && b[10] == 0xff.toByte() && b[11] == 0xff.toByte()
                (mapped && isBlockedV4(b, 12)) || (b[0].toInt() and 0xfe) == 0xfc // fc00::/7
            }
            else -> true
        }
    }

    private fun isBlockedV4(b: ByteArray, off: Int): Boolean {
        val a = b[off].toInt() and 0xff
        val c = b[off + 1].toInt() and 0xff
        return a == 0 || a == 10 || a == 127 || a >= 224 ||
            (a == 100 && c in 64..127) || (a == 169 && c == 254) ||
            (a == 172 && c in 16..31) || (a == 192 && c == 168)
    }

    fun isBlockedHostName(host: String?): Boolean {
        val h = host?.trim()?.lowercase(Locale.ROOT)?.removePrefix("[")?.removeSuffix("]") ?: return true
        if (h.isEmpty() || h == "localhost" || h.endsWith(".localhost") ||
            h.endsWith(".local") || h.endsWith(".internal")
        ) return true
        return ipLiteral(h)?.let(::isBlockedAddress) ?: false
    }

    /** Parses an IP literal without touching DNS; null for host names. */
    private fun ipLiteral(h: String): InetAddress? {
        val looksLikeIp = h.contains(':') || h.all { it.isDigit() || it == '.' }
        return if (looksLikeIp) runCatching { InetAddress.getByName(h) }.getOrNull() else null
    }

    /** Resolves the host and opens the connection only if no address it maps to is blocked. */
    fun openGuardedConnection(url: String): HttpURLConnection {
        val u = URL(url)
        val scheme = u.protocol.lowercase(Locale.ROOT)
        if (scheme != "http" && scheme != "https") throw IOException("blocked scheme")
        if (isBlockedHostName(u.host)) throw IOException("blocked host")
        val addrs = InetAddress.getAllByName(u.host)
        if (addrs.isEmpty() || addrs.any(::isBlockedAddress)) throw IOException("blocked address")
        return u.openConnection() as HttpURLConnection
    }
}
