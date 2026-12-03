package org.yaop.core.model.whiteboard

import org.json.JSONArray
import org.json.JSONObject
import org.yaop.core.model.TagColors
import org.yaop.core.sync.MergeContract

/**
 * Bridge between the board's `wb:` properties (spec/whiteboard.md) and the screen model
 * [WhiteboardData]. Writing touches only the elements that changed and keeps everything the
 * screen does not model (rich runs in notes, unknown kinds and fields) as it arrived.
 */
object BoardModel {
    private val STICKY = mapOf(
        "yellow" to WhiteboardPalette.STICKY_AMBER, "orange" to WhiteboardPalette.STICKY_AMBER,
        "blue" to WhiteboardPalette.STICKY_COBALT, "ice" to WhiteboardPalette.STICKY_ICE,
        "teal" to WhiteboardPalette.STICKY_TEAL, "green" to WhiteboardPalette.STICKY_LIME,
        "purple" to WhiteboardPalette.STICKY_PURPLE, "red" to WhiteboardPalette.STICKY_RED,
        "pink" to WhiteboardPalette.STICKY_RED, "gray" to WhiteboardPalette.STICKY_DARK,
    )
    private val SECTION = mapOf(
        "gray" to WhiteboardPalette.SECTION_SLATE, "blue" to WhiteboardPalette.SECTION_COBALT,
        "ice" to WhiteboardPalette.SECTION_TEAL, "teal" to WhiteboardPalette.SECTION_TEAL,
        "green" to WhiteboardPalette.SECTION_LIME, "yellow" to WhiteboardPalette.SECTION_AMBER,
        "orange" to WhiteboardPalette.SECTION_AMBER, "purple" to WhiteboardPalette.SECTION_PURPLE,
    )

    private fun hexFor(table: Map<String, String>, name: String, fallback: String) = table[name] ?: fallback
    private fun nameFor(table: Map<String, String>, hex: String, fallback: String): String =
        table.entries.firstOrNull { it.value.equals(hex, ignoreCase = true) }?.key
            ?: TagColors.nameOf(hex).ifEmpty { fallback }

    private fun plainText(runs: JSONArray?): String =
        if (runs == null) "" else (0 until runs.length()).joinToString("") { runs.optJSONObject(it)?.optString("text").orEmpty() }

    private fun JSONObject.f(k: String, d: Float) = (opt(k) as? Number)?.toFloat() ?: d

    /** The screen model of a board. Unknown kinds are not shown (and are kept when saving). */
    fun toData(props: JSONObject, boardId: String): WhiteboardData {
        val nodes = mutableListOf<WhiteboardNode>()
        val sections = mutableListOf<WhiteboardSection>()
        val strokes = mutableListOf<WhiteboardStroke>()
        val connectors = mutableListOf<WhiteboardConnector>()
        for (id in Board.elementIds(props)) {
            val e = props.getJSONObject(Board.PREFIX + id)
            val color = e.optString("color")
            when (e.optString("kind")) {
                "object" -> nodes += WhiteboardNode(
                    id, e.f("x", 0f), e.f("y", 0f), e.f("w", WhiteboardNode.DEFAULT_WIDTH), e.f("h", WhiteboardNode.DEFAULT_HEIGHT),
                    e.optInt("z"),
                    WhiteboardNodeContent.ObjectCard(e.optString("object_id"), if (e.optString("view") == "compact") CardViewMode.COMPACT else CardViewMode.DETAILED),
                )
                "note" -> nodes += WhiteboardNode(
                    id, e.f("x", 0f), e.f("y", 0f), e.f("w", WhiteboardNode.STICKY_DEFAULT_SIZE), e.f("h", WhiteboardNode.STICKY_DEFAULT_SIZE),
                    e.optInt("z"),
                    WhiteboardNodeContent.Sticky(plainText(e.optJSONArray("runs")), hexFor(STICKY, color, WhiteboardPalette.STICKY_AMBER)),
                )
                "text" -> nodes += WhiteboardNode(
                    id, e.f("x", 0f), e.f("y", 0f), e.f("w", 300f), e.f("h", 40f), e.optInt("z"),
                    WhiteboardNodeContent.Text(plainText(e.optJSONArray("runs")), e.optInt("size", 18), TagColors.hexOf(color).ifEmpty { "#57534E" }),
                )
                "frame" -> sections += WhiteboardSection(
                    id, e.optString("title"), e.f("x", 0f), e.f("y", 0f), e.f("w", 420f), e.f("h", 320f),
                    hexFor(SECTION, color, WhiteboardPalette.SECTION_SLATE),
                )
                "ink" -> {
                    val pts = e.optJSONArray("points") ?: JSONArray()
                    val x = e.f("x", 0f)
                    val y = e.f("y", 0f)
                    strokes += WhiteboardStroke(
                        id,
                        (0 until pts.length() / 3).map { i ->
                            StrokePoint(x + pts.optDouble(i * 3).toFloat(), y + pts.optDouble(i * 3 + 1).toFloat(), pts.optDouble(i * 3 + 2, 1.0).toFloat())
                        },
                        TagColors.hexOf(color).ifEmpty { "#57534E" },
                        e.f("width", 3.5f),
                        e.optString("tool") == "highlighter",
                    )
                }
                "edge" -> connectors += WhiteboardConnector(
                    id, e.optString("from"), e.optString("to"), e.optString("label"),
                    if (e.optString("style") == "dashed") ConnectorStyle.DASHED else ConnectorStyle.SOLID,
                    TagColors.hexOf(color).ifEmpty { "#57534E" }, e.optBoolean("directed", true),
                )
            }
        }
        return WhiteboardData(id = boardId, nodes = nodes, connectors = connectors, sections = sections, strokes = strokes)
    }

    private fun r(v: Float) = Board.round1(v.toDouble())

    /**
     * Writes [data] into a copy of [props]: changed elements are rewritten over their previous
     * value (so unknown fields survive), unchanged ones keep their exact bytes, elements removed
     * on screen lose their key. Keys of kinds the screen does not show are left alone.
     */
    fun applyData(props: JSONObject, data: WhiteboardData): JSONObject {
        val out = JSONObject(props.toString())
        val shown = setOf("object", "note", "text", "frame", "ink", "edge")
        val oldIds = props.keys().asSequence().filter { k ->
            k.startsWith(Board.PREFIX) && props.optJSONObject(k)?.optString("kind") in shown
        }.toSet()
        var nextZ = props.keys().asSequence().mapNotNull { (props.optJSONObject(it)?.opt("z") as? Number)?.toInt() }.maxOrNull()?.plus(1) ?: 0
        val written = mutableSetOf<String>()

        fun put(id: String, fields: JSONObject) {
            val key = Board.PREFIX + id
            val old = props.optJSONObject(key)
            val next = JSONObject(old?.toString() ?: "{}")
            for (k in fields.keys()) next.put(k, fields.get(k))
            if (!next.has("z") && fields.optString("kind") != "edge") next.put("z", nextZ++)
            if (old == null || MergeContract.canon(old) != MergeContract.canon(next)) out.put(key, next)
            written += key
        }

        // A colour the screen has no tint for (a pink frame) reads as the default tint; while the
        // screen keeps that tint, the original name stays.
        fun colorFor(id: String, table: Map<String, String>, hex: String, fallback: String, defaultHex: String): String {
            val old = props.optJSONObject(Board.PREFIX + id)?.optString("color").orEmpty()
            if (old.isNotEmpty() && hexFor(table, old, defaultHex).equals(hex, ignoreCase = true)) return old
            return nameFor(table, hex, fallback)
        }

        fun runsFor(id: String, text: String): JSONArray {
            val old = props.optJSONObject(Board.PREFIX + id)?.optJSONArray("runs")
            // Same visible text: keep the rich runs (mentions, tags) as they were.
            if (old != null && plainText(old) == text) return old
            return if (text.isEmpty()) JSONArray() else JSONArray().put(JSONObject().put("text", text))
        }

        for (s in data.sections) {
            put(s.id, JSONObject().put("kind", "frame").put("x", r(s.x)).put("y", r(s.y)).put("w", r(s.width)).put("h", r(s.height))
                .put("title", s.title).put("color", colorFor(s.id, SECTION, s.colorHex, "gray", WhiteboardPalette.SECTION_SLATE)))
        }
        for (n in data.nodes) {
            val f = JSONObject().put("x", r(n.x)).put("y", r(n.y)).put("w", r(n.width)).put("h", r(n.height))
            when (val c = n.content) {
                is WhiteboardNodeContent.ObjectCard -> f.put("kind", "object").put("object_id", c.objectId)
                    .put("view", if (c.viewMode == CardViewMode.COMPACT) "compact" else "card")
                is WhiteboardNodeContent.Sticky -> f.put("kind", "note").put("runs", runsFor(n.id, c.text))
                    .put("color", colorFor(n.id, STICKY, c.colorHex, "yellow", WhiteboardPalette.STICKY_AMBER))
                is WhiteboardNodeContent.Text -> f.put("kind", "text").put("runs", runsFor(n.id, c.text)).put("size", c.fontSize)
                    .put("color", TagColors.nameOf(c.colorHex).ifEmpty { "gray" })
            }
            put(n.id, f)
        }
        for (s in data.strokes) {
            if (s.points.isEmpty()) continue
            val x0 = s.points.minOf { it.x }
            val y0 = s.points.minOf { it.y }
            val flat = JSONArray()
            for (p in s.points) flat.put(Board.round1((p.x - x0).toDouble())).put(Board.round1((p.y - y0).toDouble())).put(Board.round1(p.pressure.toDouble()))
            put(s.id, JSONObject().put("kind", "ink").put("x", r(x0)).put("y", r(y0))
                .put("tool", if (s.isHighlighter) "highlighter" else "pen").put("color", TagColors.nameOf(s.colorHex).ifEmpty { "gray" })
                .put("width", r(s.strokeWidth)).put("points", flat))
        }
        for (c in data.connectors) {
            put(c.id, JSONObject().put("kind", "edge").put("from", c.fromNodeId).put("to", c.toNodeId).put("label", c.label)
                .put("style", if (c.style == ConnectorStyle.DASHED) "dashed" else "solid").put("directed", c.directed)
                .put("color", TagColors.nameOf(c.colorHex).ifEmpty { "gray" }))
        }
        for (k in oldIds - written) out.remove(k)
        return out
    }
}
