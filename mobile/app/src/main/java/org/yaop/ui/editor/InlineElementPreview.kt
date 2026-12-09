package org.yaop.ui.editor

import org.yaop.ui.common.privacyImage
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Label
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Event
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Language
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.yaop.R
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectType
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.toPlainText
import org.yaop.ui.common.TypeBadge
import org.yaop.ui.common.extractAudioDurationSeconds
import org.yaop.ui.common.resolveAudioAssetId
import org.yaop.ui.theme.AppColors
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * Pattern F: Data model for the compact floating preview popup when tapping an inline element
 * (`@mention`, `#tag`, `linkUrl`, or `Block.Bookmark`).
 */
sealed interface InlineElementPreviewData {
    data class ObjectMention(
        val obj: PkmObject?,
        val type: ObjectType?,
        val fallbackLabel: String,
        val onOpen: () -> Unit,
        val onRemove: () -> Unit,
    ) : InlineElementPreviewData

    data class TagPill(
        val tagName: String,
        val tagObj: PkmObject?,
        val onOpen: () -> Unit,
        val onRemove: () -> Unit,
    ) : InlineElementPreviewData

    data class WebLink(
        val url: String,
        val title: String,
        val description: String = "",
        val linkedObject: PkmObject? = null,
        val onOpenBrowser: () -> Unit,
        val onOpenInApp: (() -> Unit)? = null,
        val onEditLink: (() -> Unit)? = null,
        val onRemoveLink: () -> Unit,
    ) : InlineElementPreviewData

    data class DatePill(
        val isoDate: String,
        val dailyObject: PkmObject? = null,
        val mentionCount: Int = 0,
        val onOpen: () -> Unit,
        val onRemove: () -> Unit,
    ) : InlineElementPreviewData
}

/**
 * Pattern F: Compact floating preview card on tap.
 * Shows icon, title, type badge, 2–3 properties, 2-line content snippet, and action buttons.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun InlineElementPreviewPopup(
    preview: InlineElementPreviewData,
    onDismiss: () -> Unit,
) {
    val untitledLabel = stringResource(R.string.untitled_object)

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = AppColors.SurfaceElevated,
            border = BorderStroke(1.dp, AppColors.BorderHover),
            shadowElevation = 12.dp,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                when (preview) {
                    is InlineElementPreviewData.ObjectMention -> {
                        val obj = preview.obj
                        val type = preview.type
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = AppColors.Surface,
                                modifier = Modifier.size(40.dp),
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text(
                                        text = obj?.icon?.emoji ?: type?.icon?.emoji ?: "📄",
                                        fontSize = 20.sp,
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = obj?.plainTitle?.ifBlank { untitledLabel } ?: preview.fallbackLabel,
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = AppColors.TextPrimary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                if (type != null) {
                                    Spacer(modifier = Modifier.height(2.dp))
                                    TypeBadge(type = type)
                                }
                            }
                        }

                        val audioAssetId = obj?.let { resolveAudioAssetId(it) }
                        if (obj != null && !audioAssetId.isNullOrBlank()) {
                            AudioPlayerRow(
                                assetId = audioAssetId,
                                fallbackDurationSeconds = extractAudioDurationSeconds(obj).coerceAtLeast(1),
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }

                        // Up to 3 key properties
                        val propPairs = remember(obj) {
                            obj?.properties?.entries
                                ?.filter { (k, _) ->
                                    k != "blocks" && k != "asset_id" && k != "file_name" && k != "source_object_id"
                                }
                                ?.mapNotNull { (k, v) ->
                                    val formatted = when (v) {
                                        is PropertyValue.Select -> v.selectedOptionId
                                        is PropertyValue.MultiSelect -> v.selectedOptionIds.joinToString(", ")
                                        is PropertyValue.DateRange -> v.startDate
                                        is PropertyValue.Number -> v.value.toString()
                                        is PropertyValue.Checkbox -> if (v.checked) "✓" else "✗"
                                        is PropertyValue.RichText -> v.spans.toPlainText()
                                        else -> null
                                    }
                                    if (!formatted.isNullOrBlank()) k to formatted else null
                                }
                                ?.take(3)
                                .orEmpty()
                        }

                        if (propPairs.isNotEmpty()) {
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                propPairs.forEach { (k, v) ->
                                    Row(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .background(AppColors.Surface, RoundedCornerShape(6.dp))
                                            .padding(horizontal = 8.dp, vertical = 4.dp),
                                    ) {
                                        Text(
                                            text = "$k: $v",
                                            fontSize = 11.sp,
                                            color = AppColors.TextSecondary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                            }
                        }

                        // 2-line content snippet
                        val snippet = remember(obj) {
                            obj?.plainSummary?.takeIf { it.isNotBlank() }
                                ?: obj?.blocks?.mapNotNull { b ->
                                    BlockOperations.extractPlainText(b).trim().takeIf { it.isNotBlank() }
                                }?.joinToString(" ")
                                .orEmpty()
                        }
                        if (snippet.isNotBlank()) {
                            Text(
                                text = snippet,
                                fontSize = 13.sp,
                                color = AppColors.TextSecondary,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        HorizontalDivider(color = AppColors.BorderSubtle)

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ToolbarChip(
                                label = stringResource(R.string.action_remove_mention_btn),
                                leadingIcon = Icons.Default.Delete,
                                chipColor = AppColors.Danger,
                                onClick = {
                                    preview.onRemove()
                                    onDismiss()
                                },
                            )
                            if (obj != null) {
                                ToolbarChip(
                                    label = stringResource(R.string.action_open_object),
                                    leadingIcon = Icons.AutoMirrored.Filled.OpenInNew,
                                    isAccent = true,
                                    onClick = {
                                        preview.onOpen()
                                        onDismiss()
                                    },
                                )
                            }
                        }
                    }

                    is InlineElementPreviewData.TagPill -> {
                        val customHex = preview.tagObj?.icon?.colorHex
                        val tagBg = TagPalette.getPillBackground(preview.tagName, customHex)
                        val tagBorder = TagPalette.getPillBorder(preview.tagName, customHex)
                        val tagText = TagPalette.getTextColor(preview.tagName, customHex)
                        val tagHash = TagPalette.getHashColor(preview.tagName, customHex)
                        val tagAccent = TagPalette.getAccentColor(preview.tagName, customHex)

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(42.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(tagBg, RoundedCornerShape(10.dp))
                                    .border(1.dp, tagBorder, RoundedCornerShape(10.dp)),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.Label,
                                    contentDescription = null,
                                    tint = tagAccent,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        text = "#",
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Normal,
                                        color = tagHash,
                                    )
                                    Spacer(modifier = Modifier.width(2.dp))
                                    Text(
                                        text = preview.tagName,
                                        fontSize = 16.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = tagText,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                Spacer(modifier = Modifier.height(2.dp))
                                Text(
                                    text = stringResource(R.string.tags_badge),
                                    fontSize = 12.sp,
                                    color = AppColors.TextSecondary,
                                    fontWeight = FontWeight.Medium,
                                )
                            }
                        }

                        HorizontalDivider(color = AppColors.BorderSubtle)

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ToolbarChip(
                                label = stringResource(R.string.action_remove_mention_btn),
                                leadingIcon = Icons.Default.Delete,
                                chipColor = AppColors.Danger,
                                onClick = {
                                    preview.onRemove()
                                    onDismiss()
                                },
                            )
                            ToolbarChip(
                                label = stringResource(R.string.action_open_object),
                                leadingIcon = Icons.AutoMirrored.Filled.OpenInNew,
                                isAccent = true,
                                onClick = {
                                    preview.onOpen()
                                    onDismiss()
                                },
                            )
                        }
                    }

                    is InlineElementPreviewData.WebLink -> {
                        val domain = remember(preview.url) {
                            runCatching { Uri.parse(preview.url).host }.getOrNull().orEmpty().ifBlank { preview.url }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = AppColors.Surface,
                                modifier = Modifier.size(40.dp),
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Default.Language,
                                        contentDescription = null,
                                        tint = AppColors.Accent,
                                        modifier = Modifier.size(20.dp),
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = preview.title.ifBlank { domain },
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AppColors.TextPrimary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = domain,
                                    fontSize = 12.sp,
                                    color = AppColors.Accent,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }

                        if (preview.description.isNotBlank()) {
                            Text(
                                text = preview.description,
                                fontSize = 13.sp,
                                color = AppColors.TextSecondary,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        } else {
                            Text(
                                text = preview.url,
                                fontSize = 12.sp,
                                color = AppColors.TextTertiary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        HorizontalDivider(color = AppColors.BorderSubtle)

                        FlowRow(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            ToolbarChip(
                                label = stringResource(R.string.action_open_browser),
                                leadingIcon = Icons.AutoMirrored.Filled.OpenInNew,
                                isAccent = true,
                                onClick = {
                                    preview.onOpenBrowser()
                                    onDismiss()
                                },
                            )
                            if (preview.onOpenInApp != null) {
                                ToolbarChip(
                                    label = stringResource(R.string.action_open_in_app),
                                    leadingEmoji = "📄",
                                    onClick = {
                                        preview.onOpenInApp.invoke()
                                        onDismiss()
                                    },
                                )
                            }
                            if (preview.onEditLink != null) {
                                ToolbarChip(
                                    label = stringResource(R.string.action_edit_link),
                                    leadingIcon = Icons.Default.Edit,
                                    onClick = {
                                        preview.onEditLink.invoke()
                                        onDismiss()
                                    },
                                )
                            }
                            ToolbarChip(
                                label = stringResource(R.string.action_remove_link),
                                leadingIcon = Icons.Default.Delete,
                                chipColor = AppColors.Danger,
                                onClick = {
                                    preview.onRemoveLink()
                                    onDismiss()
                                },
                            )
                        }
                    }

                    is InlineElementPreviewData.DatePill -> {
                        val configuration = LocalConfiguration.current
                        val currentLocale = remember(configuration) {
                            configuration.locales[0] ?: Locale.getDefault()
                        }
                        val parsedDate = remember(preview.isoDate) {
                            runCatching { LocalDate.parse(preview.isoDate) }.getOrNull()
                        }
                        val formattedDateLong = remember(parsedDate, currentLocale) {
                            parsedDate?.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL).withLocale(currentLocale))
                                ?: preview.isoDate
                        }
                        val relativeLabel = remember(parsedDate) {
                            if (parsedDate == null) null
                            else {
                                val today = org.yaop.core.model.JournalDay.today()
                                val diff = ChronoUnit.DAYS.between(today, parsedDate)
                                when (diff) {
                                    0L -> R.string.today
                                    1L -> R.string.date_tomorrow
                                    -1L -> R.string.date_yesterday
                                    else -> null
                                }
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(AppColors.AccentSubtle, RoundedCornerShape(12.dp))
                                    .border(1.dp, AppColors.Accent.copy(alpha = 0.35f), RoundedCornerShape(12.dp)),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Event,
                                    contentDescription = null,
                                    tint = AppColors.Accent,
                                    modifier = Modifier.size(22.dp),
                                )
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = formattedDateLong,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AppColors.TextPrimary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Spacer(modifier = Modifier.height(2.dp))
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        text = stringResource(R.string.date_object_label),
                                        fontSize = 12.sp,
                                        color = AppColors.Accent,
                                        fontWeight = FontWeight.Medium,
                                    )
                                    if (relativeLabel != null) {
                                        Text(
                                            text = "•",
                                            fontSize = 11.sp,
                                            color = AppColors.TextTertiary,
                                        )
                                        Text(
                                            text = stringResource(relativeLabel),
                                            fontSize = 12.sp,
                                            color = AppColors.TextSecondary,
                                        )
                                    }
                                    if (preview.mentionCount > 0) {
                                        Text(
                                            text = "•",
                                            fontSize = 11.sp,
                                            color = AppColors.TextTertiary,
                                        )
                                        Text(
                                            text = stringResource(R.string.date_mentions_count, preview.mentionCount),
                                            fontSize = 12.sp,
                                            color = AppColors.TextSecondary,
                                        )
                                    }
                                }
                            }
                        }

                        val dailySummary = preview.dailyObject?.plainSummary?.takeIf { it.isNotBlank() }
                            ?: preview.dailyObject?.blocks?.firstOrNull()?.let { b ->
                                BlockOperations.extractSpans(b).toPlainText().trim().takeIf { it.isNotBlank() }
                            }

                        if (!dailySummary.isNullOrBlank()) {
                            Text(
                                text = dailySummary,
                                fontSize = 13.sp,
                                color = AppColors.TextSecondary,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        HorizontalDivider(color = AppColors.BorderSubtle)

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ToolbarChip(
                                label = stringResource(R.string.action_remove_date),
                                leadingIcon = Icons.Default.Delete,
                                chipColor = AppColors.Danger,
                                onClick = {
                                    preview.onRemove()
                                    onDismiss()
                                },
                            )
                            ToolbarChip(
                                label = stringResource(R.string.action_open_date),
                                leadingIcon = Icons.AutoMirrored.Filled.OpenInNew,
                                isAccent = true,
                                onClick = {
                                    preview.onOpen()
                                    onDismiss()
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * Full-screen pinch-to-zoom image preview dialog when tapping a [Block.Image].
 */
@Composable
fun FullScreenImagePreviewDialog(
    assetId: String,
    caption: String,
    refreshKey: Boolean = false,
    onDismiss: () -> Unit,
) {
    val bitmap = rememberDecodedImageForPreview(assetId, refreshKey)
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.92f))
                .pointerInput(Unit) {
                    detectTransformGestures { _, pan, zoom, _ ->
                        val nextScale = (scale * zoom).coerceIn(1f, 4f)
                        scale = nextScale
                        offset = if (nextScale > 1f) {
                            Offset(
                                x = offset.x + pan.x,
                                y = offset.y + pan.y,
                            )
                        } else {
                            Offset.Zero
                        }
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            if (bitmap != null) {
                Image(
                    bitmap = bitmap.asImageBitmap(),
                    contentDescription = caption.ifBlank { stringResource(R.string.block_type_image) },
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .graphicsLayer(
                            scaleX = scale,
                            scaleY = scale,
                            translationX = offset.x,
                            translationY = offset.y,
                        ).privacyImage(),
                )
            } else {
                Text(
                    text = stringResource(R.string.media_loading),
                    color = Color.White,
                    fontSize = 14.sp,
                )
            }

            // Close button at top-end
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(20.dp)
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(AppColors.SurfaceElevated.copy(alpha = 0.85f), CircleShape)
                    .clickable(onClick = onDismiss),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Default.Close,
                    contentDescription = stringResource(R.string.back),
                    tint = Color.White,
                    modifier = Modifier.size(20.dp),
                )
            }

            if (caption.isNotBlank()) {
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .background(Color.Black.copy(alpha = 0.65f))
                        .padding(horizontal = 20.dp, vertical = 14.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = caption,
                        color = Color.White,
                        fontSize = 14.sp,
                    )
                }
            }
        }
    }
}
