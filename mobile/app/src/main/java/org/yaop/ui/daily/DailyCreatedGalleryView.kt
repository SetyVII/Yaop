package org.yaop.ui.daily

import org.yaop.ui.common.privacyImage
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Search
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectType
import org.yaop.ui.common.TypeBadge
import org.yaop.ui.common.extractAudioDurationSeconds
import org.yaop.ui.common.rememberDecodedThumbnail
import org.yaop.ui.common.resolveAudioAssetId
import org.yaop.ui.common.resolveImageAssetId
import org.yaop.ui.editor.AudioPlayerRow
import org.yaop.ui.theme.AppColors
import java.time.LocalDate
import java.util.Locale

private enum class CreatedFilter {
    ALL,
    MEDIA,
    NOTES,
    TASKS,
    OTHER,
}

@Composable
fun DailyCreatedGalleryView(
    selectedDate: LocalDate,
    currentLocale: Locale,
    createdObjects: List<PkmObject>,
    allTypes: List<ObjectType>,
    onNavigateToObject: (String) -> Unit,
    onToggleTask: (PkmObject) -> Unit,
    onCreateObject: (String) -> Unit,
    referencesCount: Int = 0,
    onSwitchToReferences: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    var activeFilter by remember { mutableStateOf(CreatedFilter.ALL) }
    var inlineQuery by remember(selectedDate) { mutableStateOf("") }
    val untitledLabel = stringResource(R.string.untitled_object)

    val mediaObjects = remember(createdObjects) {
        createdObjects.filter {
            val t = it.typeId
            t == "image" || t == "type_image" || t == "pdf" || t == "type_pdf" ||
                t == "audio" || t == "type_audio" || t == "web" || t == "type_weblink"
        }
    }
    val noteObjects = remember(createdObjects) {
        createdObjects.filter { it.typeId == DefaultTypes.NOTE.id || it.typeId == "type_note" }
    }
    val taskObjects = remember(createdObjects) {
        createdObjects.filter { it.typeId == DefaultTypes.TASK.id || it.typeId == "type_task" }
    }
    val otherObjects = remember(createdObjects) {
        createdObjects.filter {
            it !in mediaObjects && it !in noteObjects && it !in taskObjects
        }
    }

    val filteredList = remember(createdObjects, activeFilter, inlineQuery) {
        val base = when (activeFilter) {
            CreatedFilter.ALL -> createdObjects
            CreatedFilter.MEDIA -> mediaObjects
            CreatedFilter.NOTES -> noteObjects
            CreatedFilter.TASKS -> taskObjects
            CreatedFilter.OTHER -> otherObjects
        }
        val needle = inlineQuery.trim()
        if (needle.isEmpty()) base
        else base.filter { it.plainTitle.contains(needle, ignoreCase = true) }
    }
    var showAll by remember(createdObjects, activeFilter, inlineQuery) { mutableStateOf(false) }
    val displayedList = if (showAll) filteredList else filteredList.take(20)

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (createdObjects.size > 6) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(AppColors.Surface, RoundedCornerShape(12.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    imageVector = Icons.Default.Search,
                    contentDescription = null,
                    tint = AppColors.TextTertiary,
                    modifier = Modifier.size(16.dp),
                )
                BasicTextField(
                    value = inlineQuery,
                    onValueChange = { inlineQuery = it },
                    singleLine = true,
                    textStyle = TextStyle(fontSize = 13.sp, color = AppColors.TextPrimary),
                    cursorBrush = SolidColor(AppColors.Accent),
                    modifier = Modifier.weight(1f),
                    decorationBox = { inner ->
                        if (inlineQuery.isEmpty()) {
                            Text(
                                text = stringResource(R.string.filter_inline_placeholder),
                                fontSize = 13.sp,
                                color = AppColors.TextTertiary,
                            )
                        }
                        inner()
                    },
                )
                if (inlineQuery.isNotEmpty()) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = stringResource(R.string.action_close),
                        tint = AppColors.TextTertiary,
                        modifier = Modifier
                            .size(16.dp)
                            .clickable { inlineQuery = "" },
                    )
                }
            }
        }
        // Filter pills
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TimelineFilterChip(
                title = stringResource(R.string.created_filter_all_items, createdObjects.size),
                isSelected = activeFilter == CreatedFilter.ALL,
                onClick = { activeFilter = CreatedFilter.ALL },
            )
            TimelineFilterChip(
                title = stringResource(R.string.created_filter_media),
                isSelected = activeFilter == CreatedFilter.MEDIA,
                onClick = { activeFilter = CreatedFilter.MEDIA },
            )
            TimelineFilterChip(
                title = stringResource(R.string.created_filter_notes),
                isSelected = activeFilter == CreatedFilter.NOTES,
                onClick = { activeFilter = CreatedFilter.NOTES },
            )
            TimelineFilterChip(
                title = stringResource(R.string.created_filter_tasks),
                isSelected = activeFilter == CreatedFilter.TASKS,
                onClick = { activeFilter = CreatedFilter.TASKS },
            )
            if (otherObjects.isNotEmpty()) {
                TimelineFilterChip(
                    title = stringResource(R.string.created_filter_other),
                    isSelected = activeFilter == CreatedFilter.OTHER,
                    onClick = { activeFilter = CreatedFilter.OTHER },
                )
            }
        }

        if (createdObjects.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(AppColors.Surface, RoundedCornerShape(14.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(14.dp))
                    .padding(28.dp),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(AppColors.SurfaceElevated, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Default.GridView,
                            contentDescription = null,
                            tint = AppColors.Accent,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                    Text(
                        text = stringResource(R.string.created_gallery_empty_title),
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = AppColors.TextPrimary,
                    )
                    Text(
                        text = stringResource(R.string.created_gallery_empty_desc),
                        fontSize = 12.sp,
                        color = AppColors.TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(AppColors.SurfaceElevated, RoundedCornerShape(8.dp))
                                .clickable { onCreateObject(DefaultTypes.NOTE.id) }
                                .padding(horizontal = 12.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = stringResource(R.string.created_new_note),
                                color = AppColors.TextPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(AppColors.Accent.copy(alpha = 0.2f), RoundedCornerShape(8.dp))
                                .clickable { onCreateObject(DefaultTypes.TASK.id) }
                                .padding(horizontal = 12.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = stringResource(R.string.created_new_task),
                                color = AppColors.Accent,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }

                    if (referencesCount > 0 && onSwitchToReferences != null) {
                        Spacer(modifier = Modifier.height(10.dp))
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(AppColors.AccentSubtle, RoundedCornerShape(10.dp))
                                .border(1.dp, AppColors.Accent.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
                                .clickable { onSwitchToReferences() }
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Default.Link,
                                contentDescription = null,
                                tint = AppColors.Accent,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                text = stringResource(R.string.view_references_hint, referencesCount),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AppColors.Accent,
                            )
                        }
                    }
                }
            }
        } else {
            // Staggered 2-Column Masonry Wall
            val col1 = remember(displayedList) { displayedList.filterIndexed { i, _ -> i % 2 == 0 } }
            val col2 = remember(displayedList) { displayedList.filterIndexed { i, _ -> i % 2 != 0 } }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    col1.forEach { obj ->
                        GalleryObjectCard(
                            obj = obj,
                            allTypes = allTypes,
                            currentLocale = currentLocale,
                            untitledLabel = untitledLabel,
                            onNavigateToObject = onNavigateToObject,
                            onToggleTask = onToggleTask,
                        )
                    }
                }
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    col2.forEach { obj ->
                        GalleryObjectCard(
                            obj = obj,
                            allTypes = allTypes,
                            currentLocale = currentLocale,
                            untitledLabel = untitledLabel,
                            onNavigateToObject = onNavigateToObject,
                            onToggleTask = onToggleTask,
                        )
                    }
                }
            }

            if (!showAll && filteredList.size > 20) {
                Text(
                    text = stringResource(R.string.home_see_all),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.Accent,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .clickable { showAll = true }
                        .padding(horizontal = 4.dp, vertical = 2.dp),
                )
            }
        }
    }
}

@Composable
fun GalleryObjectCard(
    obj: PkmObject,
    allTypes: List<ObjectType>,
    currentLocale: Locale,
    untitledLabel: String,
    onNavigateToObject: (String) -> Unit,
    onToggleTask: (PkmObject) -> Unit,
) {
    val objType = allTypes.find { it.id == obj.typeId }
    val isTask = obj.typeId == DefaultTypes.TASK.id
    val isDone = obj.isTaskDone
    val time = remember(obj) { getObjectLocalTime(obj) }
    val timeFormatted = remember(time, currentLocale) {
        time?.let { formatObjectTime(it, currentLocale) }
    }
    val snippet = remember(obj) { getObjectPreviewSnippet(obj) }
    val imageAssetId = remember(obj) { resolveImageAssetId(obj) }
    val audioAssetId = remember(obj) { resolveAudioAssetId(obj) }
    val decodedThumb = imageAssetId?.let { rememberDecodedThumbnail(it, targetMaxSidePx = 400) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(AppColors.Surface, RoundedCornerShape(12.dp))
            .clickable { onNavigateToObject(obj.id) },
    ) {
        // Hero Image Thumbnail if available
        if (decodedThumb != null) {
            Image(
                bitmap = decodedThumb.bitmap.asImageBitmap(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 100.dp, max = 200.dp)
                    .clip(RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp)).privacyImage(),
            )
        }

        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            // Header: Emoji / Checkbox + Title
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (isTask) {
                    Checkbox(
                        checked = isDone,
                        onCheckedChange = { onToggleTask(obj) },
                        colors = CheckboxDefaults.colors(
                            checkedColor = AppColors.Accent,
                            uncheckedColor = AppColors.BorderHover,
                            checkmarkColor = AppColors.Background,
                        ),
                        modifier = Modifier.size(18.dp),
                    )
                } else if (!obj.icon?.emoji.isNullOrBlank()) {
                    Text(text = obj.icon.emoji, fontSize = 13.sp)
                }

                Text(
                    text = obj.plainTitle.ifBlank { untitledLabel },
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (isTask && isDone) AppColors.TextTertiary else AppColors.TextPrimary,
                    textDecoration = if (isTask && isDone) TextDecoration.LineThrough else TextDecoration.None,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
            }

            // Audio player if Audio object
            if (!audioAssetId.isNullOrBlank()) {
                AudioPlayerRow(
                    assetId = audioAssetId,
                    fallbackDurationSeconds = extractAudioDurationSeconds(obj),
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            // Excerpt snippet
            if (snippet.isNotBlank() && decodedThumb == null && audioAssetId.isNullOrBlank()) {
                Text(
                    text = snippet,
                    fontSize = 11.sp,
                    color = AppColors.TextSecondary,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            // Footer: TypeBadge + subtle time tag (optional)
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                if (objType != null) {
                    TypeBadge(type = objType)
                } else {
                    Spacer(modifier = Modifier.width(1.dp))
                }

                if (timeFormatted != null) {
                    Text(
                        text = timeFormatted,
                        fontSize = 10.sp,
                        color = AppColors.TextTertiary,
                    )
                }
            }
        }
    }
}

@Composable
internal fun TimelineFilterChip(
    title: String,
    isSelected: Boolean,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(16.dp))
            .background(
                color = if (isSelected) AppColors.Accent.copy(alpha = 0.2f) else AppColors.Surface,
                shape = RoundedCornerShape(16.dp),
            )
            .border(
                width = 1.dp,
                color = if (isSelected) AppColors.Accent else AppColors.BorderSubtle,
                shape = RoundedCornerShape(16.dp),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = title,
            fontSize = 12.sp,
            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
            color = if (isSelected) AppColors.Accent else AppColors.TextSecondary,
        )
    }
}
