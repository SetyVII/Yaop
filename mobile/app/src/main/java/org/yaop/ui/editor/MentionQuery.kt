package org.yaop.ui.editor

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.PkmObject
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.ObjectType
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.toPlainText
import org.yaop.ui.common.extractImageTags
import java.text.Normalizer
import java.util.Locale

/**
 * Parsed representation of a `@tipo/nombre` or `@nombre` mention query.
 */
internal data class ParsedMentionQuery(
    val rawQuery: String,
    val hasTypeSlash: Boolean,
    val resolvedType: ObjectType?,
    val typeToken: String,
    val nameQuery: String,
)

internal fun String.stripMentionAccents(): String =
    Normalizer.normalize(this, Normalizer.Form.NFD)
        .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
        .lowercase(Locale.ROOT)

private fun parseCsvAliases(raw: String): List<String> =
    raw.split(',')
        .map { it.trim().stripMentionAccents() }
        .filter { it.isNotEmpty() }

/**
 * Loads localized `@tipo/` aliases from `R.string.mention_aliases_*` reactively according to the
 * active device locale. Adding a new language only requires translating `mention_aliases_*` in `strings.xml`.
 */
@Composable
internal fun rememberLocalizedTypeAliases(): Map<String, List<String>> {
    val img = stringResource(R.string.mention_aliases_image)
    val aud = stringResource(R.string.mention_aliases_audio)
    val pdf = stringResource(R.string.mention_aliases_pdf)
    val note = stringResource(R.string.mention_aliases_note)
    val journal = stringResource(R.string.mention_aliases_journal)
    val book = stringResource(R.string.mention_aliases_book)
    val task = stringResource(R.string.mention_aliases_task)
    val person = stringResource(R.string.mention_aliases_person)
    val project = stringResource(R.string.mention_aliases_project)
    val web = stringResource(R.string.mention_aliases_web)
    val collection = stringResource(R.string.mention_aliases_collection)
    val tag = stringResource(R.string.mention_aliases_tag)

    return remember(img, aud, pdf, note, journal, book, task, person, project, web, collection, tag) {
        mapOf(
            "image" to parseCsvAliases(img),
            "audio" to parseCsvAliases(aud),
            "pdf" to parseCsvAliases(pdf),
            "note" to parseCsvAliases(note),
            "journal" to parseCsvAliases(journal),
            "book" to parseCsvAliases(book),
            "task" to parseCsvAliases(task),
            "person" to parseCsvAliases(person),
            "project" to parseCsvAliases(project),
            "web" to parseCsvAliases(web),
            "collection" to parseCsvAliases(collection),
            "tag" to parseCsvAliases(tag),
        )
    }
}

/**
 * How a type is written in `@tipo/nombre`: lowercase, no accents, spaces and `_` become `-`.
 * "Web Links" → `web-links`, "Modelos de IA" → `modelos-de-ia`.
 */
internal fun mentionTypeSlug(name: String): String =
    name.stripMentionAccents().trim().replace(Regex("[\\s_-]+"), "-").trim('-')

/**
 * Key used to compare a typed type token with a type: the slug without separators, so
 * `web-links`, `weblinks`, `web links` and `web_links` all match "Web Links".
 */
internal fun mentionTypeKey(name: String): String = mentionTypeSlug(name).replace("-", "")

/**
 * Returns the primary localized keyword for `@tipo/` autocomplete chips (first alias in `strings.xml`
 * for the active locale, falling back to the [mentionTypeSlug] of `type.name`).
 */
internal fun preferredTypeMentionKeyword(
    type: ObjectType,
    localizedAliases: Map<String, List<String>>,
): String {
    val canon = type.id
    return localizedAliases[canon]?.firstOrNull()
        ?: mentionTypeSlug(type.name).ifEmpty { type.id }
}

/**
 * Parses a raw `@...` mention query, resolving `@tipo/nombre` prefixes using the active locale's
 * `mention_aliases_*` resources plus each [ObjectType]'s canonical `id` and `name`.
 */
internal fun parseMentionQuery(
    rawQuery: String,
    allTypes: List<ObjectType>,
    localizedAliases: Map<String, List<String>> = emptyMap(),
): ParsedMentionQuery {
    val clean = rawQuery.trim().removePrefix("@")
    if (!clean.contains('/')) {
        return ParsedMentionQuery(
            rawQuery = clean,
            hasTypeSlash = false,
            resolvedType = null,
            typeToken = "",
            nameQuery = clean,
        )
    }
    val typePart = clean.substringBefore('/').trim()
    val namePart = clean.substringAfter('/').trim()
    val normType = mentionTypeKey(typePart)

    val resolved = if (normType.isBlank()) {
        null
    } else {
        // 1. Exact match by id, name, or localized alias from strings.xml
        allTypes.firstOrNull { t ->
            mentionTypeKey(t.id) == normType ||
                mentionTypeKey(t.name) == normType ||
                localizedAliases[t.id]?.any { mentionTypeKey(it) == normType } == true
        } ?: if (normType.length >= 2) {
            // 2. Prefix match (e.g. @im/ or @aud/ or @lib/)
            allTypes.firstOrNull { t ->
                mentionTypeKey(t.id).startsWith(normType) ||
                    mentionTypeKey(t.name).startsWith(normType) ||
                    localizedAliases[t.id]?.any { mentionTypeKey(it).startsWith(normType) } == true
            }
        } else {
            null
        }
    }

    return ParsedMentionQuery(
        rawQuery = clean,
        hasTypeSlash = true,
        resolvedType = resolved,
        typeToken = typePart,
        nameQuery = namePart,
    )
}

/**
 * Returns object types (built-in and user-created) whose name, id, localized alias, or any word of
 * the name starts with [prefix] (before typing `/`). "mode" matches "Modelos de IA" and
 * "Modelos de referencia"; "refe" matches the second one too.
 * Types used most recently come first ([recentTypeIds], most recent first), then the built-in
 * priority order.
 */
internal fun matchingTypesForMentionPrefix(
    prefix: String,
    allTypes: List<ObjectType>,
    localizedAliases: Map<String, List<String>> = emptyMap(),
    recentTypeIds: List<String> = emptyList(),
): List<ObjectType> {
    val key = mentionTypeKey(prefix.trim().removePrefix("@"))
    val priorityIds = listOf("image", "audio", "pdf", "note", "task", "book", "person", "project", "web")
    fun rank(ids: List<String>, id: String) = ids.indexOf(id).let { if (it >= 0) it else Int.MAX_VALUE }
    val ordered = allTypes.sortedWith(
        compareBy<ObjectType>({ rank(recentTypeIds, it.id) }, { rank(priorityIds, it.id) }),
    )
    if (key.isEmpty()) return ordered
    return ordered.filter { t ->
        mentionTypeKey(t.id).startsWith(key) ||
            mentionTypeKey(t.name).startsWith(key) ||
            mentionTypeSlug(t.name).split('-').any { word -> key.length >= 2 && word.startsWith(key) } ||
            localizedAliases[t.id]?.any { mentionTypeKey(it).startsWith(key) } == true
    }
}

/**
 * Resolves human-readable tag names attached to [obj] (both direct `tags` property and inline block tags).
 */
internal fun resolveObjectTagNames(
    obj: PkmObject,
    allTags: List<PkmObject>,
): List<String> {
    val rawIds = extractImageTags(obj)
    val direct = rawIds.mapNotNull { idOrName ->
        val tagObj = allTags.find {
            it.id == idOrName || it.plainTitle.equals(idOrName, ignoreCase = true)
        }
        (tagObj?.plainTitle ?: idOrName).trim().removePrefix("#").takeIf { it.isNotBlank() }
    }
    val inlineTags = obj.blocks.flatMap { block ->
        BlockOperations.extractSpans(block)
            .filterIsInstance<InlineSpan.Tag>()
            .mapNotNull { it.tagName.trim().removePrefix("#").takeIf { n -> n.isNotBlank() } }
    }
    return (direct + inlineTags).distinctBy { it.lowercase(Locale.ROOT) }
}

/**
 * Matches [obj] against a mention search query across:
 * 1. Object title & aliases
 * 2. Underlying file name (`file_name` property or PDF block filename)
 * 3. Object tags (`#tags`) — essential when searching thousands of untitled images/audios
 */
internal fun matchesObjectMentionQuery(
    obj: PkmObject,
    query: String,
    allTags: List<PkmObject>,
): Boolean {
    val cleanQ = query.trim().removePrefix("#").stripMentionAccents()
    if (cleanQ.isBlank()) return true

    if (obj.plainTitle.stripMentionAccents().contains(cleanQ)) return true
    if (obj.aliases.any { it.stripMentionAccents().contains(cleanQ) }) return true

    val propFileName = (obj.property("file_name") as? PropertyValue.RichText)?.spans?.toPlainText().orEmpty()
    if (propFileName.isNotBlank() && propFileName.stripMentionAccents().contains(cleanQ)) return true

    val pdfFileName = obj.blocks.filterIsInstance<Block.Pdf>().firstOrNull()?.fileName.orEmpty()
    if (pdfFileName.isNotBlank() && pdfFileName.stripMentionAccents().contains(cleanQ)) return true

    val tagNames = resolveObjectTagNames(obj, allTags)
    if (tagNames.any { it.stripMentionAccents().contains(cleanQ) }) return true

    return false
}
