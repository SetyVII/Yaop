package org.yaop.core.model.whiteboard

import org.json.JSONArray
import org.json.JSONObject
import org.yaop.core.model.TagColors
import kotlin.math.floor

/**
 * Whiteboard contract (spec/whiteboard.md): each element is a property `wb:<id>`, so the per-key
 * merge keeps two devices' edits apart. Pure functions; the canvas UI builds on them.
 */
object Board {
    const val PREFIX = "wb:"

    /** Round to 0.1, half up, the same in every client. */
    fun round1(v: Double): Double = floor(v * 10 + 0.5) / 10

    private fun JSONObject.num(k: String, d: Double): Double = (opt(k) as? Number)?.toDouble() ?: d
    private fun JSONObject.str(k: String): String = (opt(k) as? String).orEmpty()
    private fun list(v: Any?): List<JSONObject> =
        (v as? JSONArray)?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } }.orEmpty()
    private fun colorOr(v: Any?, fallback: String) = TagColors.nameOf(v as? String).ifEmpty { fallback }
    private fun textRuns(t: String) = if (t.isEmpty()) JSONArray() else JSONArray().put(JSONObject().put("text", t))

    /** Element ids in screen order: by z then id, edges last. */
    fun elementIds(props: JSONObject): List<String> {
        data class El(val id: String, val edge: Boolean, val z: Double)
        val els = props.keys().asSequence().filter { it.startsWith(PREFIX) }.mapNotNull { k ->
            val m = props.optJSONObject(k) ?: return@mapNotNull null
            val kind = m.opt("kind") as? String ?: return@mapNotNull null
            El(k.removePrefix(PREFIX), kind == "edge", m.num("z", 0.0))
        }.toList()
        return els.sortedWith(
            compareBy<El> { it.edge }.thenBy { if (it.edge) 0.0 else it.z }.thenBy { it.id },
        ).map { it.id }
    }

    private val WEB_COLORS = mapOf("amber" to "yellow", "blue" to "blue", "green" to "green", "purple" to "purple", "rose" to "pink")

    /** An old `canvas_data` (Android or web shape) as `wb:` properties. */
    fun fromLegacy(d: JSONObject): JSONObject {
        val out = JSONObject()
        var z = 0
        fun box(m: JSONObject, x: String, y: String, w: String, h: String, dw: Double, dh: Double, dx: Double, dy: Double) =
            JSONObject().put("x", round1(m.num(x, dx))).put("y", round1(m.num(y, dy)))
                .put("w", round1(m.num(w, dw))).put("h", round1(m.num(h, dh)))
        val android = listOf("sections", "strokes", "connectors").any { d.has(it) } ||
            list(d.opt("nodes")).any { it.has("content") }
        if (d.has("edges") || !android) {
            for (n in list(d.opt("nodes"))) {
                val e = box(n, "x", "y", "w", "h", 200.0, 110.0, 40.0, 40.0).put("z", z++)
                when (n.opt("kind")) {
                    "object" -> e.put("kind", "object").put("object_id", n.str("objectId")).put("view", "card")
                    "frame" -> e.put("kind", "frame").put("title", n.str("text")).put("color", WEB_COLORS[n.str("color")] ?: "gray")
                    else -> e.put("kind", "note").put("runs", textRuns(n.str("text"))).put("color", WEB_COLORS[n.str("color")] ?: "yellow")
                }
                out.put(PREFIX + n.str("id"), e)
            }
            for (ed in list(d.opt("edges"))) {
                out.put(
                    PREFIX + ed.str("id"),
                    JSONObject().put("kind", "edge").put("from", ed.str("from")).put("to", ed.str("to")).put("label", "")
                        .put("style", "solid").put("directed", true).put("color", "gray"),
                )
            }
            return out
        }
        for (s in list(d.opt("sections"))) {
            out.put(
                PREFIX + s.str("id"),
                box(s, "x", "y", "width", "height", 420.0, 320.0, 0.0, 0.0).put("kind", "frame").put("z", z++)
                    .put("title", s.str("title")).put("color", colorOr(s.opt("colorHex"), "gray")),
            )
        }
        for (n in list(d.opt("nodes"))) {
            val c = n.optJSONObject("content") ?: JSONObject()
            val e = box(n, "x", "y", "width", "height", 240.0, 150.0, 0.0, 0.0).put("z", z++)
            when (c.str("type")) {
                "object_card" -> e.put("kind", "object").put("object_id", c.str("objectId"))
                    .put("view", if (c.str("viewMode") == "COMPACT") "compact" else "card")
                "sticky" -> e.put("kind", "note").put("runs", textRuns(c.str("text"))).put("color", colorOr(c.opt("colorHex"), "yellow"))
                else -> e.put("kind", "text").put("runs", textRuns(c.str("text"))).put("size", c.num("fontSize", 18.0))
                    .put("color", colorOr(c.opt("colorHex"), "gray"))
            }
            out.put(PREFIX + n.str("id"), e)
        }
        for (s in list(d.opt("strokes"))) {
            val pts = list(s.opt("points"))
            if (pts.isEmpty()) continue
            val x0 = pts.minOf { it.num("x", 0.0) }
            val y0 = pts.minOf { it.num("y", 0.0) }
            val flat = JSONArray()
            for (p in pts) flat.put(round1(p.num("x", 0.0) - x0)).put(round1(p.num("y", 0.0) - y0)).put(round1(p.num("pressure", 1.0)))
            out.put(
                PREFIX + s.str("id"),
                JSONObject().put("kind", "ink").put("x", round1(x0)).put("y", round1(y0)).put("z", z++)
                    .put("tool", if (s.optBoolean("isHighlighter", false)) "highlighter" else "pen")
                    .put("color", colorOr(s.opt("colorHex"), "gray")).put("width", round1(s.num("strokeWidth", 3.5)))
                    .put("points", flat),
            )
        }
        for (c in list(d.opt("connectors"))) {
            out.put(
                PREFIX + c.str("id"),
                JSONObject().put("kind", "edge").put("from", c.str("fromNodeId")).put("to", c.str("toNodeId"))
                    .put("label", c.str("label")).put("style", if (c.str("style") == "DASHED") "dashed" else "solid")
                    .put("directed", c.optBoolean("directed", true)).put("color", colorOr(c.opt("colorHex"), "gray")),
            )
        }
        return out
    }
}
