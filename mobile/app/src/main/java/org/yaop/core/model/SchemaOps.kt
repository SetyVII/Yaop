package org.yaop.core.model

import org.json.JSONObject

/**
 * Schema changes contract (`spec/schema.md`, yaop-schema/1): moving an object between types
 * without losing properties or blocks.
 */
object SchemaOps {
    /** Fixed types can never change type, and nothing can be converted into them. */
    val FIXED_TYPES: Set<String> = setOf("image", "audio", "pdf", "video", "file", "journal", "tag")

    /** Special property keys that never count as loose properties. */
    val SPECIAL_PROPERTY_KEYS: Set<String> = setOf(
        "blocks", "icon", "cover", "aliases", "summary", "pinned", "is_template", "tags",
    )

    fun isFixedType(typeId: String): Boolean = typeId.trim().lowercase() in FIXED_TYPES

    data class TypeChangeResult(
        val typeId: String,
        val loose: List<String> = emptyList(),
        val error: String? = null,
    )

    /**
     * Pure `changeType(object, to, toKeys)` from `spec/schema.md`:
     * never deletes, renames or converts any property; only validates and lists loose keys
     * sorted in Unicode code point order.
     */
    fun changeType(
        currentTypeId: String,
        propertyKeys: Collection<String>,
        to: String,
        toKeys: Collection<String>,
    ): TypeChangeResult {
        if (isFixedType(currentTypeId) || isFixedType(to)) {
            return TypeChangeResult(typeId = currentTypeId, error = "fixed_type")
        }
        if (to == currentTypeId) {
            return TypeChangeResult(typeId = to, loose = emptyList())
        }
        val target = toKeys.toSet()
        val loose = propertyKeys
            .filter { it !in SPECIAL_PROPERTY_KEYS && it !in target }
            .distinct()
            .sortedWith(Comparator { a, b -> compareCodePoints(a, b) })
        return TypeChangeResult(typeId = to, loose = loose)
    }

    /** Wire-JSON convenience overload (for conformance fixtures and wire-level checks). */
    fun changeTypeWire(obj: JSONObject, to: String, toKeys: Collection<String>): TypeChangeResult {
        val typeId = obj.optString("type_id", "")
        val props = obj.optJSONObject("properties")
        val keys = buildList {
            if (props != null) {
                val it = props.keys()
                while (it.hasNext()) add(it.next())
            }
        }
        return changeType(typeId, keys, to, toKeys)
    }

    /** Computes the loose property keys of [obj] when moved to [to] with target keys [toKeys]. */
    fun changeType(obj: PkmObject, to: String, toKeys: Collection<String>): Pair<PkmObject, TypeChangeResult> {
        val wireKeys = buildSet {
            addAll(obj.properties.keys)
            obj.wireProps?.let { raw ->
                runCatching { JSONObject(raw) }.getOrNull()?.let { jo ->
                    val it = jo.keys()
                    while (it.hasNext()) add(it.next())
                }
            }
        }
        val result = changeType(obj.typeId, wireKeys, to, toKeys)
        if (result.error != null || result.typeId == obj.typeId) {
            return obj to result
        }
        return obj.copy(typeId = result.typeId) to result
    }

    private fun compareCodePoints(a: String, b: String): Int {
        var i = 0
        var j = 0
        while (i < a.length && j < b.length) {
            val ca = a.codePointAt(i)
            val cb = b.codePointAt(j)
            if (ca != cb) return ca.compareTo(cb)
            i += Character.charCount(ca)
            j += Character.charCount(cb)
        }
        return (a.length - i).compareTo(b.length - j)
    }
}
