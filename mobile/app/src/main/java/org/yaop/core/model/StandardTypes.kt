package org.yaop.core.model

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * The standard types' properties come from spec/fixtures/types/standard.json (spec/types.md), the
 * same file desktop, web and Go build from. Gradle copies it into the APK as a resource, so a
 * change to the contract reaches Android without touching Kotlin.
 */
object StandardTypes {
    private val doc: JSONObject by lazy {
        val stream = StandardTypes::class.java.classLoader?.getResourceAsStream("org/yaop/types/standard.json")
            ?: error("standard.json missing from the build (see syncStandardTypes in app/build.gradle.kts)")
        JSONObject(stream.bufferedReader().use { it.readText() })
    }

    private fun label(labels: JSONObject?, fallback: String): String {
        val lang = Locale.getDefault().language
        return labels?.optString(lang)?.takeIf { it.isNotBlank() }
            ?: labels?.optString("en")?.takeIf { it.isNotBlank() }
            ?: fallback
    }

    private fun kindOf(kind: String): PropertyKind = when (kind) {
        "number" -> PropertyKind.NUMBER
        "date" -> PropertyKind.DATE_RANGE
        "select" -> PropertyKind.SELECT
        "multi_select" -> PropertyKind.MULTI_SELECT
        "checkbox" -> PropertyKind.CHECKBOX
        "url" -> PropertyKind.URL
        "object" -> PropertyKind.OBJECT_SELECT
        "media" -> PropertyKind.MEDIA_REF
        else -> PropertyKind.RICH_TEXT
    }

    /** Properties of a standard type, labels in the device language and colours as canonical hex. */
    fun properties(typeId: String): List<PropertyDefinition> {
        val types = doc.getJSONArray("types")
        val type = (0 until types.length()).map { types.getJSONObject(it) }.firstOrNull { it.getString("id") == typeId }
            ?: return emptyList()
        val props = type.optJSONArray("properties") ?: JSONArray()
        return (0 until props.length()).map { props.getJSONObject(it) }.map { p ->
            val key = p.getString("key")
            val opts = p.optJSONArray("options") ?: JSONArray()
            PropertyDefinition(
                id = key,
                name = label(p.optJSONObject("labels"), key),
                kind = kindOf(p.getString("kind")),
                targetTypeId = p.optString("target_type").takeIf { it.isNotBlank() },
                options = (0 until opts.length()).map { opts.getJSONObject(it) }.map { o ->
                    SelectOption(
                        id = o.getString("id"),
                        label = label(o.optJSONObject("labels"), o.getString("id")),
                        colorHex = TagColors.hexOf(o.optString("color")).ifBlank { "#7B91AE" },
                    )
                },
                isSystem = p.optBoolean("system", false),
            )
        }
    }
}
