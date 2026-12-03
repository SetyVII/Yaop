package org.yaop.core.model

import org.yaop.core.sync.MergeContract
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Tag colours (spec/object.md §Tag colours): the canonical hex of a palette name travels in
 * `icon.color_hex`; every client reads it back as a palette name and draws its own shade.
 */
object TagColors {
    val PALETTE: List<Pair<String, String>> = listOf(
        "blue" to "#1D4ED8", "purple" to "#6D28D9", "red" to "#B91C1C", "green" to "#15803D",
        "yellow" to "#A16207", "orange" to "#C2410C", "teal" to "#0F766E", "pink" to "#BE185D",
        "ice" to "#0E7490", "gray" to "#57534E",
    )

    /** Canonical hex stored for a palette name ("" for an unknown name). */
    fun hexOf(name: String): String = PALETTE.firstOrNull { it.first == name.trim().lowercase() }?.second.orEmpty()

    /** A stored value as a palette name; "" when it carries no colour. */
    fun nameOf(value: String?): String {
        val v = value?.trim().orEmpty()
        if (hexOf(v).isNotEmpty()) return v.lowercase()
        val (h, s, l) = hsl(v) ?: return ""
        if (s < 0.18 || l > 0.97 || l < 0.05) return "gray"
        var best = ""
        var bestD = Double.MAX_VALUE
        for ((name, hex) in PALETTE.dropLast(1)) {
            var d = abs(h - hsl(hex)!!.first)
            d = min(d, 360 - d)
            if (d < bestD) {
                best = name
                bestD = d
            }
        }
        return best
    }

    /** Colour of a tag without one: palette[sum of the UTF-8 bytes of tagKey(name) mod 9]. */
    fun defaultFor(tagName: String): String {
        val sum = MergeContract.tagKey(tagName).toByteArray(Charsets.UTF_8).sumOf { it.toInt() and 0xff }
        return PALETTE[sum % 9].first
    }

    /** The canonical hex a tag is drawn with: its stored colour, or its shared default. */
    fun displayHex(tagName: String, stored: String?): String =
        hexOf(nameOf(stored).ifEmpty { defaultFor(tagName) })

    private fun hsl(v: String): Triple<Double, Double, Double>? {
        if (!Regex("^#[0-9a-fA-F]{6}$").matches(v)) return null
        val n = v.substring(1).toInt(16)
        val r = (n shr 16 and 255) / 255.0
        val g = (n shr 8 and 255) / 255.0
        val b = (n and 255) / 255.0
        val mx = max(r, max(g, b))
        val mn = min(r, min(g, b))
        val l = (mx + mn) / 2
        if (mx == mn) return Triple(0.0, 0.0, l)
        val d = mx - mn
        val s = if (l > 0.5) d / (2 - mx - mn) else d / (mx + mn)
        var h = when (mx) {
            r -> ((g - b) / d) % 6
            g -> (b - r) / d + 2
            else -> (r - g) / d + 4
        } * 60
        if (h < 0) h += 360
        return Triple(h, s, l)
    }
}
