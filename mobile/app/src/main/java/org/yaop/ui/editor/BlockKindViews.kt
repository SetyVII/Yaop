package org.yaop.ui.editor

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.lerp
import kotlin.math.PI
import kotlin.math.sin
import androidx.compose.ui.draw.rotate
import org.yaop.ui.theme.AppMotion
import org.yaop.ui.common.privacyImage
import androidx.compose.ui.layout.ContentScale
import coil3.compose.AsyncImage
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Language
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.PkmObject
import org.yaop.core.model.HeadingLevel
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.ObjectType
import org.yaop.core.model.toTextSpan
import org.yaop.core.model.toVisibleString
import org.yaop.ui.common.LinkPreviewCard
import org.yaop.ui.theme.AppColors
import org.yaop.ui.theme.YaopTheme

/**
 * Inline presentation of a [Block.Canvas] on a document page.
 */
@Composable
internal fun CanvasInlineBlockView(
    block: Block.Canvas,
    onOpenCanvas: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(AppColors.SurfaceElevated, RoundedCornerShape(14.dp))
            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(14.dp))
            .clickable(onClick = onOpenCanvas)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(text = "🎨", fontSize = 18.sp)
            Text(
                text = stringResource(R.string.whiteboard_inline_canvas_badge),
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextPrimary,
            )
            Spacer(modifier = Modifier.weight(1f))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(AppColors.Accent.copy(alpha = 0.15f))
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
                Text(
                    text = stringResource(
                        R.string.whiteboard_nodes_and_strokes_badge,
                        block.data.nodes.size,
                        block.data.strokes.size,
                    ),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    color = AppColors.Accent,
                )
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .background(AppColors.Surface)
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(8.dp))
                .clickable(onClick = onOpenCanvas)
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = stringResource(R.string.whiteboard_open_canvas_button),
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                color = AppColors.Accent,
            )
            Icon(
                imageVector = Icons.AutoMirrored.Filled.OpenInNew,
                contentDescription = stringResource(R.string.whiteboard_open_canvas_button),
                tint = AppColors.Accent,
                modifier = Modifier.size(15.dp),
            )
        }
    }
}

/**
 * Bookmark card block view.
 * Tapping invokes [onTap] (which opens Pattern F preview popup with Open in browser / Remove options).
 */
@Composable
internal fun BookmarkBlockView(
    block: Block.Bookmark,
    onTap: () -> Unit,
) {
    if (block.title.isBlank() && block.description.isBlank() && block.url.isNotBlank()) {
        LinkPreviewCard(
            url = block.url,
            onOpenInBrowser = { onTap() },
        )
    } else {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(AppColors.SurfaceElevated, RoundedCornerShape(12.dp))
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
                .clickable(onClick = onTap)
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(AppColors.Surface, RoundedCornerShape(8.dp)),
                contentAlignment = Alignment.Center,
            ) {
                if (!block.thumbnailUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = block.thumbnailUrl,
                        contentDescription = block.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize().privacyImage(),
                    )
                } else {
                    Icon(
                        imageVector = Icons.Default.Language,
                        contentDescription = null,
                        tint = AppColors.Accent,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = block.title.ifBlank { block.url },
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (block.description.isNotBlank()) {
                    Text(
                        text = block.description,
                        fontSize = 12.sp,
                        color = AppColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Text(
                    text = block.url,
                    fontSize = 11.sp,
                    color = AppColors.Accent,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/**
 * Flat Toggle block view: children are subsequent blocks in the document with `indentLevel > block.indentLevel`.
 * When collapsed and `hiddenChildrenCount > 0`, displays a `+N` badge on the right.
 */
@Composable
internal fun ToggleBlockView(
    block: Block.Toggle,
    enabled: Boolean,
    hiddenChildrenCount: Int,
    focusRequester: FocusRequester,
    onFocusGained: () -> Unit,
    onUpdate: (Block) -> Unit,
    onTextChange: (String) -> Unit,
    onSpansChange: ((List<InlineSpan>, Int) -> List<InlineSpan>?)?,
    onEnterPressed: (before: String, after: String) -> Unit,
    onEnterAtOffset: ((Int) -> Unit)?,
    onBackspaceOnEmpty: () -> Unit,
    allObjects: List<PkmObject>,
    allTypes: List<ObjectType>,
    tagColors: Map<String, String> = emptyMap(),
    onNavigateToObject: ((String) -> Unit)?,
    onNavigateToTag: ((String) -> Unit)?,
    onNavigateToDate: ((java.time.LocalDate) -> Unit)? = null,
    onTapInlinePill: ((MarkdownPill) -> Unit)?,
    activeTypingFormats: Set<String>?,
    activeTextColor: String?,
    activeBgColor: String?,
    hasExplicitTextColor: Boolean = false,
    hasExplicitBgColor: Boolean = false,
    onCursorMoved: (() -> Unit)? = null,
    onSelectionChange: ((TextRange) -> Unit)?,
    requestedCursorOffset: Int?,
    textSyncRevision: Int = 0,
    onCursorOffsetConsumed: (() -> Unit)?,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // One chevron that turns 90° (snappy); the revealed children fade in as new rows.
        val chevronTurn by animateFloatAsState(
            targetValue = if (block.isExpanded) 90f else 0f,
            animationSpec = AppMotion.snappy(),
            label = "toggleChevron",
        )
        Icon(
            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = stringResource(R.string.block_type_toggle),
            tint = AppColors.TextSecondary,
            modifier = Modifier
                .size(22.dp)
                .rotate(chevronTurn)
                .clip(RoundedCornerShape(4.dp))
                .clickable { onUpdate(block.copy(isExpanded = !block.isExpanded)) },
        )
        Spacer(modifier = Modifier.width(4.dp))
        Box(modifier = Modifier.weight(1f)) {
            BlockTextField(
                text = block.spans.toVisibleString(),
                onTextChange = onTextChange,
                spans = block.spans,
                onSpansChange = onSpansChange,
                placeholder = stringResource(R.string.placeholder_toggle),
                textStyle = TextStyle(
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Medium,
                    color = AppColors.TextPrimary,
                ),
                focusRequester = focusRequester,
                onFocusGained = onFocusGained,
                onEnter = onEnterPressed,
                onEnterAtOffset = onEnterAtOffset,
                onBackspaceOnEmpty = onBackspaceOnEmpty,
                allObjects = allObjects,
                allTypes = allTypes,
                tagColors = tagColors,
                onNavigateToObject = onNavigateToObject,
                onNavigateToTag = onNavigateToTag,
                onNavigateToDate = onNavigateToDate,
                onTapInlinePill = onTapInlinePill,
                activeTypingFormats = activeTypingFormats,
                activeTextColor = activeTextColor,
                activeBgColor = activeBgColor,
                hasExplicitTextColor = hasExplicitTextColor,
                hasExplicitBgColor = hasExplicitBgColor,
                onCursorMoved = onCursorMoved,
                onSelectionChange = onSelectionChange,
                requestedCursorOffset = requestedCursorOffset,
                externalTextRevision = textSyncRevision,
                onCursorOffsetConsumed = onCursorOffsetConsumed,
                enabled = enabled,
            )
        }
        if (!block.isExpanded && hiddenChildrenCount > 0) {
            Spacer(modifier = Modifier.width(6.dp))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(AppColors.SurfaceElevated, RoundedCornerShape(6.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(6.dp))
                    .clickable { onUpdate(block.copy(isExpanded = true)) }
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = stringResource(R.string.toggle_hidden_items_badge, hiddenChildrenCount),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.Accent,
                )
            }
        }
    }
}

@Preview(showBackground = true, backgroundColor = 0xFF0D0D0E)
@Composable
fun MarkdownBlocksPreview() {
    YaopTheme {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(AppColors.Background)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val blocks = listOf(
                Block.Paragraph("1", "Texto".toTextSpan()),
                Block.Heading("2", HeadingLevel.H1, "Encabezado 1".toTextSpan()),
                Block.Heading("3", HeadingLevel.H2, "Encabezado 2".toTextSpan()),
                Block.Heading("4", HeadingLevel.H3, "Encabezado 3".toTextSpan()),
                Block.NumberedList("5", 1, "Lista numerada".toTextSpan()),
                Block.AlphabeticList("5b", 1, "Alphabetic list".toTextSpan()),
                Block.BulletList("6", "Bullet list".toTextSpan()),
                Block.RomanList("7", 1, "Lista Romana".toTextSpan()),
                Block.Toggle(
                    "8",
                    "Toggle".toTextSpan(),
                    isExpanded = true,
                ),
                Block.Todo("9", checked = false, "Tareas".toTextSpan()),
                Block.Quote("10", "Bloque de citas".toTextSpan()),
                Block.Math("11", latex = ""),
                Block.Table("12"),
                Block.Code("13", code = "", language = "javascript"),
            )

            blocks.forEach { b ->
                val requester = remember { FocusRequester() }
                BlockItemView(
                    block = b,
                    focusRequester = requester,
                    isFocused = false,
                    onFocusGained = {},
                    onUpdate = {},
                    onTextChange = {},
                    onDelete = {},
                    onEnterPressed = { _, _ -> },
                    onBackspaceOnEmpty = {},
                )
            }
        }
    }
}

/**
 * ElevenLabs-aligned circular todo indicator drawn in a single drawBehind pass:
 * one float animator drives the stone-to-ink fill, gentle scale pulse, and rounded-cap check
 * stroke with zero recompositions during animation and zero nested child composables.
 */
@Composable
internal fun TodoCheckBox(checked: Boolean, onToggle: () -> Unit) {
    val progress = animateFloatAsState(
        targetValue = if (checked) 1f else 0f,
        animationSpec = AppMotion.snappy(),
        label = "todoProgress",
    )
    val uncheckedFill = AppColors.Surface
    val uncheckedStroke = AppColors.BorderHover
    val checkedFill = AppColors.Accent
    val tickColor = AppColors.AccentInk
    Box(
        modifier = Modifier
            .size(19.dp)
            .clip(CircleShape)
            .clickable(onClick = onToggle)
            .drawBehind {
                val p = progress.value.coerceIn(0f, 1f)
                val pulse = 1f + 0.06f * sin(p * PI).toFloat()
                val strokePx = 1.5.dp.toPx()
                val r = ((size.minDimension - strokePx) * 0.5f) * pulse
                val cx = size.width * 0.5f
                val cy = size.height * 0.5f
                val center = Offset(cx, cy)

                // Soft warm stone fill -> solid ElevenLabs Ink fill
                drawCircle(
                    color = lerp(uncheckedFill, checkedFill, p),
                    radius = r,
                    center = center,
                )
                // Crisp ring fades smoothly into the ink fill
                if (p < 0.98f) {
                    drawCircle(
                        color = lerp(uncheckedStroke, checkedFill, p),
                        radius = r,
                        center = center,
                        style = Stroke(width = strokePx),
                    )
                }
                // Rounded-cap geometric check drawn progressively across the second half of the transition
                val tickP = ((p - 0.2f) / 0.8f).coerceIn(0f, 1f)
                if (tickP > 0.01f) {
                    val tickStroke = 1.75.dp.toPx()
                    val x1 = cx - r * 0.42f
                    val y1 = cy + r * 0.02f
                    val x2 = cx - r * 0.10f
                    val y2 = cy + r * 0.34f
                    val x3 = cx + r * 0.44f
                    val y3 = cy - r * 0.28f

                    val seg1 = (tickP / 0.38f).coerceIn(0f, 1f)
                    drawLine(
                        color = tickColor,
                        start = Offset(x1, y1),
                        end = Offset(x1 + (x2 - x1) * seg1, y1 + (y2 - y1) * seg1),
                        strokeWidth = tickStroke,
                        cap = StrokeCap.Round,
                    )
                    if (tickP > 0.38f) {
                        val seg2 = ((tickP - 0.38f) / 0.62f).coerceIn(0f, 1f)
                        drawLine(
                            color = tickColor,
                            start = Offset(x2, y2),
                            end = Offset(x2 + (x3 - x2) * seg2, y2 + (y3 - y2) * seg2),
                            strokeWidth = tickStroke,
                            cap = StrokeCap.Round,
                        )
                    }
                }
            },
    )
}
