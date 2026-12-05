package org.yaop.ui.editor

// The `@` suggestion row of the editor toolbar (Dynamic Island): type filters, matching objects,
// date chips and "create". It only reads and reports taps; BlockListEditor applies the choice.

import org.yaop.ui.common.privacyImage
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectType
import org.yaop.ui.common.extractAudioDurationSeconds
import org.yaop.ui.common.rememberDecodedThumbnail
import org.yaop.ui.common.resolveImageAssetId
import org.yaop.ui.theme.AppColors
import java.time.format.DateTimeFormatter

/** `@` suggestion bar limits: a short list that narrows while typing (full list in the `⌄` sheet). */
private const val MENTION_MAX_TYPES = 6
private const val MENTION_MAX_OBJECTS = 10

/**
 * [onOpenSelector] opens the full object sheet with (type id, query); [onCreate] gets the name to
 * create and the type the query named, or null when the user still has to pick one.
 */
@Composable
internal fun MentionResultsRow(
    query: String,
    allTypes: List<ObjectType>,
    localizedTypeAliases: Map<String, List<String>>,
    recentTypeIds: List<String>,
    allActiveObjects: List<PkmObject>,
    allTags: List<PkmObject>,
    onBack: () -> Unit,
    onOpenSelector: (typeId: String?, query: String) -> Unit,
    onPickType: (ObjectType) -> Unit,
    onPickObject: (PkmObject) -> Unit,
    onPickDate: (isoDate: String) -> Unit,
    onCreate: (name: String, type: ObjectType?) -> Unit,
) {
    val q = query
    val today = org.yaop.core.model.JournalDay.today()
    val todayLabel = stringResource(R.string.date_today)
    val tomorrowLabel = stringResource(R.string.date_tomorrow)
    val yesterdayLabel = stringResource(R.string.date_yesterday)
    val untitledLabel = stringResource(R.string.untitled_object)

    val parsed = remember(q, allTypes, localizedTypeAliases) {
        parseMentionQuery(q, allTypes, localizedTypeAliases)
    }
    val matchingTypes = remember(q, parsed, allTypes, localizedTypeAliases, recentTypeIds) {
        if (parsed.hasTypeSlash) {
            emptyList()
        } else {
            matchingTypesForMentionPrefix(q, allTypes, localizedTypeAliases, recentTypeIds)
                .take(MENTION_MAX_TYPES)
        }
    }

    val allMatchingObjects = remember(q, parsed, allActiveObjects, allTags) {
        if (parsed.hasTypeSlash && parsed.resolvedType != null) {
            val targetCanon = parsed.resolvedType.id
            allActiveObjects
                .filter { obj ->
                    obj.typeId == targetCanon &&
                        matchesObjectMentionQuery(obj, parsed.nameQuery, allTags)
                }
                .sortedByDescending { it.updatedAt }
        } else if (q.isBlank()) {
            allActiveObjects.sortedByDescending { it.updatedAt }
        } else {
            allActiveObjects
                .filter { obj -> matchesObjectMentionQuery(obj, parsed.rawQuery, allTags) }
                .sortedByDescending { it.updatedAt }
        }
    }
    val matchingObjects = remember(allMatchingObjects) {
        allMatchingObjects.take(MENTION_MAX_OBJECTS)
    }
    val effectiveCreateName = remember(parsed, q) {
        if (parsed.hasTypeSlash && parsed.resolvedType != null) parsed.nameQuery else q
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "back_mention",
                title = stringResource(R.string.back),
                icon = Icons.AutoMirrored.Filled.ArrowBack,
                onClick = onBack,
            ),
        )

        // Active @tipo/ filter badge + "Gallery (N)" / "View all (N)" quick sheet trigger
        if (parsed.hasTypeSlash && parsed.resolvedType != null) {
            val resolvedType = parsed.resolvedType
            val isImageType = resolvedType.id == DefaultTypes.IMAGE.id
            val openSheetLabel = if (isImageType) {
                stringResource(R.string.mention_open_gallery, allMatchingObjects.size)
            } else {
                stringResource(R.string.mention_open_list, allMatchingObjects.size)
            }
            ToolbarChip(
                label = openSheetLabel,
                leadingEmoji = resolvedType.icon.emoji ?: "🔍",
                isAccent = true,
                isActive = true,
                onClick = { onOpenSelector(resolvedType.id, parsed.nameQuery) },
            )
        } else {
            // @tipo/ filter chips so user can filter by type even if they don't remember the object name
            for (type in matchingTypes) {
                val localizedKeyword = preferredTypeMentionKeyword(type, localizedTypeAliases)
                ToolbarChip(
                    label = "@$localizedKeyword/",
                    leadingEmoji = type.icon.emoji ?: "📄",
                    isAccent = true,
                    onClick = { onPickType(type) },
                )
            }
        }

        // Matching objects (with real image thumbnails and audio durations!)
        for (obj in matchingObjects) {
            val canonType = obj.typeId
            when (canonType) {
                DefaultTypes.IMAGE.id -> {
                    MentionImageToolbarChip(
                        obj = obj,
                        allTags = allTags,
                        untitledLabel = untitledLabel,
                        onClick = { onPickObject(obj) },
                    )
                }
                DefaultTypes.AUDIO.id -> {
                    val dur = formatDurationSeconds(extractAudioDurationSeconds(obj).coerceAtLeast(1))
                    val titleText = obj.plainTitle.ifBlank { untitledLabel }
                    ToolbarChip(
                        label = "$titleText ($dur)",
                        leadingEmoji = "🎙️",
                        onClick = { onPickObject(obj) },
                    )
                }
                else -> {
                    val emoji = obj.icon?.emoji
                        ?: allTypes.find { it.id == canonType }?.icon?.emoji
                        ?: "📄"
                    ToolbarChip(
                        label = obj.plainTitle.ifBlank { untitledLabel },
                        leadingEmoji = emoji,
                        onClick = { onPickObject(obj) },
                    )
                }
            }
        }

        if (!parsed.hasTypeSlash) {
            // Date chips driven by localized R.string.date_* resources (accent-insensitive)
            val normQ = q.stripMentionAccents()
            if (normQ.isBlank() ||
                todayLabel.stripMentionAccents().startsWith(normQ) ||
                "today".startsWith(normQ)
            ) {
                ToolbarChip(
                    label = todayLabel,
                    leadingEmoji = "📅",
                    isAccent = true,
                    onClick = {
                        onPickDate(today.format(DateTimeFormatter.ISO_LOCAL_DATE))
                    },
                )
            }
            if (normQ.isBlank() ||
                tomorrowLabel.stripMentionAccents().startsWith(normQ) ||
                "tomorrow".startsWith(normQ)
            ) {
                ToolbarChip(
                    label = tomorrowLabel,
                    leadingEmoji = "📅",
                    onClick = {
                        onPickDate(today.plusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE))
                    },
                )
            }
            if (normQ.isNotBlank() &&
                (yesterdayLabel.stripMentionAccents().startsWith(normQ) ||
                    "yesterday".startsWith(normQ))
            ) {
                ToolbarChip(
                    label = yesterdayLabel,
                    leadingEmoji = "📅",
                    onClick = {
                        onPickDate(today.minusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE))
                    },
                )
            }
        }

        if (effectiveCreateName.isNotBlank()) {
            ToolbarChip(
                label = parsed.resolvedType?.let { type ->
                    stringResource(R.string.mention_create_in_type, effectiveCreateName, type.name)
                } ?: stringResource(R.string.mention_create_named, effectiveCreateName),
                isAccent = true,
                isActive = allMatchingObjects.isEmpty(),
                onClick = { onCreate(effectiveCreateName, parsed.resolvedType) },
            )
        }

        // `⌄` button to open Pattern E Half-height Universal Object Selector Sheet
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "more_mentions",
                title = stringResource(R.string.action_more_results),
                icon = Icons.Filled.KeyboardArrowDown,
                tint = AppColors.Accent,
                onClick = {
                    val selectorQuery = if (parsed.hasTypeSlash && parsed.resolvedType != null) parsed.nameQuery else q
                    onOpenSelector(parsed.resolvedType?.id, selectorQuery)
                },
            ),
        )
    }
}

/**
 * Compact chip with a real decoded image thumbnail for the Dynamic Island `@mention` toolbar row.
 * Lets the user visually identify an image in the horizontal bar without relying solely on filenames.
 */
@Composable
private fun MentionImageToolbarChip(
    obj: PkmObject,
    allTags: List<PkmObject>,
    untitledLabel: String,
    onClick: () -> Unit,
) {
    val assetId = resolveImageAssetId(obj)
    val thumb = if (!assetId.isNullOrBlank()) {
        rememberDecodedThumbnail(assetId, targetMaxSidePx = 128)
    } else {
        null
    }
    val tagNames = remember(obj, allTags) { resolveObjectTagNames(obj, allTags) }
    val displayTitle = remember(obj, tagNames, untitledLabel) {
        val raw = obj.plainTitle.trim()
        val firstTag = tagNames.firstOrNull()?.let { "#$it" }
        if (raw.isNotBlank() && firstTag != null) {
            "$raw · $firstTag"
        } else {
            raw.ifBlank { firstTag ?: untitledLabel }
        }
    }

    Row(
        modifier = Modifier
            .height(36.dp)
            .widthIn(max = 190.dp)
            .clip(RoundedCornerShape(9.dp))
            .background(AppColors.Surface, RoundedCornerShape(9.dp))
            .border(BorderStroke(1.dp, AppColors.BorderSubtle), RoundedCornerShape(9.dp))
            .clickable(onClick = onClick)
            .padding(start = 4.dp, end = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        Box(
            modifier = Modifier
                .size(28.dp)
                .clip(RoundedCornerShape(6.dp))
                .background(AppColors.SurfaceElevated, RoundedCornerShape(6.dp)),
            contentAlignment = Alignment.Center,
        ) {
            if (thumb != null) {
                Image(
                    bitmap = thumb.bitmap.asImageBitmap(),
                    contentDescription = displayTitle,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(28.dp).privacyImage(),
                )
            } else {
                Text(text = "🖼️", fontSize = 13.sp)
            }
        }
        Text(
            text = displayTitle,
            fontSize = 12.5.sp,
            fontWeight = FontWeight.Medium,
            color = AppColors.TextPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
