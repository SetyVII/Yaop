package org.yaop.ui.editor

// Finds the objects a block mentions: structured mention runs, pills and `@name` in plain text.

import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.filled.Check
import org.yaop.core.model.PkmObject
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.ObjectType

internal fun resolveInlinePillObject(
    rawTarget: String,
    allObjects: List<PkmObject>,
    allTypes: List<ObjectType>,
    tagColors: Map<String, String> = emptyMap(),
): PkmObject? {
    val clean = rawTarget.trim().removePrefix("@").removePrefix("#").trim()
    // Check direct object ID match first (from structured InlineSpan.Mention or raw target)
    allObjects.find { it.id == rawTarget || it.id == clean }?.let { return it }

    val targetParts = clean.split('/')
    if (targetParts.size >= 2) {
        val wantedType = targetParts.first().trim().replace(" ", "")
        val wantedName = targetParts.drop(1).joinToString("/").trim()
        val matchingTypeObjects = allObjects.filter { obj ->
            val objTypeName = allTypes.find { it.id == obj.typeId }?.name.orEmpty()
            objTypeName.replace(" ", "").equals(wantedType, ignoreCase = true) ||
                obj.typeId.replace("type_", "").replace("_", "").equals(wantedType, ignoreCase = true)
        }
        return matchingTypeObjects.find { it.plainTitle.equals(wantedName, ignoreCase = true) }
            ?: allObjects.find { it.plainTitle.equals(wantedName, ignoreCase = true) }
            ?: matchingTypeObjects.find {
                it.plainTitle.startsWith(wantedName.take(4), ignoreCase = true) ||
                    wantedName.startsWith(it.plainTitle.take(4), ignoreCase = true)
            }
            ?: matchingTypeObjects.firstOrNull()
    }
    return allObjects.find {
        it.plainTitle.equals(clean, ignoreCase = true) ||
            it.plainTitle.replace(" ", "_").equals(clean, ignoreCase = true)
    } ?: allObjects.find {
        clean.length >= 3 && it.plainTitle.contains(clean, ignoreCase = true)
    }
}

private val BRACKET_MENTION_REGEX = Regex("""@\[([^\]]+)]|\[\[([^\]]+)]]""")
private val WORD_MENTION_REGEX = Regex("""(?<=^|[\s(\[])@([a-zA-Z0-9_\u00C0-\u017F\-]+)""")

private fun isWordBoundaryBeforeAt(text: String, atIndex: Int): Boolean {
    if (atIndex <= 0) return true
    val prev = text[atIndex - 1]
    return prev.isWhitespace() || prev == '(' || prev == '['
}

private fun isWordBoundaryAfterMention(text: String, endIndex: Int): Boolean {
    if (endIndex >= text.length) return true
    val next = text[endIndex]
    return next.isWhitespace() || next == ')' || next == ']' || next == '!' ||
        next == '?' || next == ',' || next == '.' || next == ';' || next == ':'
}

/**
 * Robustly extracts all [PkmObject]s referenced inside a block (via structured [InlineSpan.Mention],
 * rendered pills, `@token`, or `@ObjectName` in plain text).
 */
internal fun findReferencedObjects(
    blockSpans: List<InlineSpan>,
    plainText: String,
    allObjects: List<PkmObject>,
    allTypes: List<ObjectType>,
    tagColors: Map<String, String> = emptyMap(),
): List<PkmObject> {
    val hasAt = plainText.indexOf('@') >= 0
    val hasWiki = plainText.contains("[[")
    val hasMentionSpan = blockSpans.any { it is InlineSpan.Mention }
    if (!hasAt && !hasWiki && !hasMentionSpan) {
        return emptyList()
    }
    val results = mutableListOf<PkmObject>()
    val seenIds = mutableSetOf<String>()

    // 1. Structured InlineSpan.Mention spans
    if (hasMentionSpan) {
        for (span in blockSpans) {
            if (span is InlineSpan.Mention) {
                val matched = allObjects.find { it.id == span.targetObjectId }
                    ?: resolveInlinePillObject(span.fallbackText ?: span.targetObjectId, allObjects, allTypes)
                if (matched != null && seenIds.add(matched.id)) {
                    results.add(matched)
                }
            }
        }
    }

    // 2. Bracketed mention tokens @[...] or [[...]]
    if (hasWiki || plainText.contains("@[")) {
        BRACKET_MENTION_REGEX.findAll(plainText).forEach { match ->
            val target = match.groupValues[1].ifBlank { match.groupValues[2] }.trim()
            val matched = resolveInlinePillObject(target, allObjects, allTypes)
            if (matched != null && seenIds.add(matched.id)) {
                results.add(matched)
            }
        }
    }

    if (hasAt) {
        // 3. Word-based @mentions (e.g. @1000032463 or @Nayuta)
        WORD_MENTION_REGEX.findAll(plainText).forEach { match ->
            val token = match.groupValues[1].trim()
            val matched = resolveInlinePillObject(token, allObjects, allTypes)
            if (matched != null && seenIds.add(matched.id)) {
                results.add(matched)
            }
        }

        // 4. Multi-word object titles directly matching "@title" in text without compiling Regex per object
        for (obj in allObjects) {
            val title = obj.plainTitle.trim()
            if (title.length >= 2 && !seenIds.contains(obj.id)) {
                var searchFrom = 0
                while (searchFrom < plainText.length) {
                    val atIdx = plainText.indexOf('@', searchFrom)
                    if (atIdx < 0 || atIdx + 1 + title.length > plainText.length) break
                    if (
                        isWordBoundaryBeforeAt(plainText, atIdx) &&
                        plainText.regionMatches(atIdx + 1, title, 0, title.length, ignoreCase = true) &&
                        isWordBoundaryAfterMention(plainText, atIdx + 1 + title.length)
                    ) {
                        if (seenIds.add(obj.id)) {
                            results.add(obj)
                        }
                        break
                    }
                    searchFrom = atIdx + 1
                }
            }
        }
    }

    return results
}
