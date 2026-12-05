package org.yaop.ui.editor

import org.yaop.ui.tutorial.TourAnchor
import org.yaop.ui.tutorial.TourIds
import org.yaop.ui.tutorial.tourAnchor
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
import org.yaop.ui.common.extractAudioDurationSeconds
import org.yaop.ui.common.resolveAudioAssetId
import org.yaop.ui.common.resolveImageAssetId
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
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
import androidx.compose.material.icons.automirrored.filled.FormatIndentDecrease
import androidx.compose.material.icons.automirrored.filled.FormatIndentIncrease
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.AlternateEmail
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import org.yaop.ui.common.SubtleSwipeActionBox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.BlockTypeKeys
import org.yaop.core.model.PkmObject
import org.yaop.core.model.HeadingLevel
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.ObjectType
import org.yaop.core.model.toAlphabetic
import org.yaop.core.model.toPlainText
import org.yaop.core.model.toRoman
import org.yaop.core.model.toTextSpan
import org.yaop.core.model.toVisibleString
import org.yaop.ui.common.LinkPreviewCard
import org.yaop.ui.theme.AppColors
import org.yaop.ui.theme.YaopTheme
import kotlinx.coroutines.withTimeoutOrNull

private val BLOCK_TYPE_MENU_OPTIONS = listOf(
    BlockTypeKeys.PARAGRAPH to R.string.block_type_paragraph,
    BlockTypeKeys.H1 to R.string.block_type_h1,
    BlockTypeKeys.H2 to R.string.block_type_h2,
    BlockTypeKeys.H3 to R.string.block_type_h3,
    BlockTypeKeys.H4 to R.string.block_type_h4,
    BlockTypeKeys.TODO to R.string.block_type_todo,
    BlockTypeKeys.BULLET to R.string.block_type_bullet,
    BlockTypeKeys.NUMBERED to R.string.block_type_numbered,
    BlockTypeKeys.ALPHABETIC to R.string.block_type_alphabetic,
    BlockTypeKeys.ROMAN to R.string.block_type_roman,
    BlockTypeKeys.QUOTE to R.string.block_type_quote,
    BlockTypeKeys.CALLOUT to R.string.block_type_callout,
    BlockTypeKeys.GROUP to R.string.block_type_group,
    BlockTypeKeys.CODE to R.string.block_type_code,
    BlockTypeKeys.MATH to R.string.block_type_math,
    BlockTypeKeys.TABLE to R.string.block_type_table,
    BlockTypeKeys.DIVIDER to R.string.block_type_divider,
    BlockTypeKeys.TOGGLE to R.string.block_type_toggle,
    BlockTypeKeys.BOOKMARK to R.string.block_type_bookmark,
)

// Line spacing as on web and desktop (.bt 1.6, headings too): 15sp text on a 24sp line.
private const val BODY_LINE_FACTOR = 1.6f
private val BodyLineHeight = (15 * BODY_LINE_FACTOR).sp

private val CALLOUT_EMOJIS = listOf("💡", "⚠️", "❗", "✅", "📌", "🔥", "ℹ️")

// Shared empty render for plain unstyled text. Avoids allocating an AnnotatedString copy of the
// whole block on every keystroke when there are no pills/styles to draw.
private val EmptyMarkdownRender = MarkdownRender(
    text = AnnotatedString(""),
    offsetMapping = OffsetMapping.Identity,
    pills = emptyList(),
)

/**
 * Clean, structured entry point for rendering an editor block using a cohesive [BlockItemContext].
 * Optimizes Jetpack Compose recomposition by grouping visual state and stable callbacks.
 */
@Composable
fun BlockItemView(
    block: Block,
    context: BlockItemContext,
    modifier: Modifier = Modifier,
) {
    BlockItemView(
        block = block,
        focusRequester = context.focusRequester,
        isFocused = context.visualState.isFocused,
        onFocusGained = { context.actions.onFocusGained() },
        onFocusCleared = { context.actions.onFocusCleared() },
        onUpdate = { context.actions.onUpdate(it) },
        onTextChange = { context.actions.onTextChange(it) },
        onDelete = { context.actions.onDelete() },
        onEnterPressed = { b, a -> context.actions.onEnterPressed(b, a) },
        onBackspaceOnEmpty = { context.actions.onBackspaceOnEmpty() },
        modifier = modifier,
        onSelectionChange = { context.actions.onSelectionChange(it) },
        requestedCursorOffset = context.visualState.requestedCursorOffset,
        textSyncRevision = context.visualState.textSyncRevision,
        onCursorOffsetConsumed = { context.actions.onCursorOffsetConsumed() },
        allObjects = context.environment.allObjects,
        allTypes = context.environment.allTypes,
        onNavigateToObject = { context.navigation.onNavigateToObject(it) },
        onNavigateToTag = { context.navigation.onNavigateToTag(it) },
        onNavigateToDate = { context.navigation.onNavigateToDate(it) },
        activeTypingFormats = context.visualState.activeTypingFormats,
        activeTextColor = context.visualState.activeTextColor,
        activeBgColor = context.visualState.activeBgColor,
        hasExplicitTextColor = context.visualState.hasExplicitTextColor,
        hasExplicitBgColor = context.visualState.hasExplicitBgColor,
        onCursorMoved = { context.actions.onCursorMoved() },
        onAudioRecorded = { id, bytes, dur -> context.actions.onAudioRecorded(id, bytes, dur) },
        mediaRefreshKeys = context.environment.mediaRefreshKeys,
        onSpansChange = { spans, caret -> context.actions.onSpansChange(spans, caret) },
        onEnterAtOffset = { context.actions.onEnterAtOffset(it) },
        onExitSpecialBlock = { context.actions.onExitSpecialBlock() },
        onActiveTableColumnChange = { context.actions.onActiveTableColumnChange(it) },
        onTapInlinePill = { context.navigation.onTapInlinePill(it) },
        onTapBookmark = { context.navigation.onTapBookmark(it) },
        onTapImage = { context.navigation.onTapImage(it) },
        onOpenCanvas = { context.navigation.onOpenCanvas(it) },
        hiddenChildrenCount = context.visualState.hiddenChildrenCount,
        isFirstInGroup = context.visualState.isFirstInGroup,
        isLastInGroup = context.visualState.isLastInGroup,
        isSelectionMode = context.visualState.isSelectionMode,
        isSelected = context.visualState.isSelected,
        onToggleSelection = { context.actions.onToggleSelection() },
        onLongPressSelect = { context.actions.onLongPressSelect() },
        onMoveUp = { context.actions.onMoveUp() },
        onMoveDown = { context.actions.onMoveDown() },
        onHorizontalIndentDelta = { context.actions.onHorizontalIndentDelta(it) },
        tagColors = context.environment.tagColors,
    )
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun BlockItemView(
    block: Block,
    focusRequester: FocusRequester,
    isFocused: Boolean,
    onFocusGained: () -> Unit,
    onUpdate: (Block) -> Unit,
    onTextChange: (String) -> Unit,
    onDelete: () -> Unit,
    onEnterPressed: (before: String, after: String) -> Unit,
    onBackspaceOnEmpty: () -> Unit,
    modifier: Modifier = Modifier,
    onFocusCleared: () -> Unit = {},
    onSelectionChange: ((TextRange) -> Unit)? = null,
    requestedCursorOffset: Int? = null,
    textSyncRevision: Int = 0,
    onCursorOffsetConsumed: (() -> Unit)? = null,
    allObjects: List<PkmObject> = emptyList(),
    allTypes: List<ObjectType> = emptyList(),
    tagColors: Map<String, String> = emptyMap(),
    onNavigateToObject: ((String) -> Unit)? = null,
    onNavigateToTag: ((String) -> Unit)? = null,
    onNavigateToDate: ((java.time.LocalDate) -> Unit)? = null,
    activeTypingFormats: Set<String>? = null,
    activeTextColor: String? = null,
    activeBgColor: String? = null,
    hasExplicitTextColor: Boolean = false,
    hasExplicitBgColor: Boolean = false,
    onCursorMoved: (() -> Unit)? = null,
    onAudioRecorded: ((blockId: String, bytes: ByteArray, durationSeconds: Int) -> Unit)? = null,
    mediaRefreshKeys: Set<String> = emptySet(),
    onSpansChange: ((List<InlineSpan>, Int) -> List<InlineSpan>?)? = null,
    onEnterAtOffset: ((Int) -> Unit)? = null,
    onExitSpecialBlock: (() -> Unit)? = null,
    onActiveTableColumnChange: ((Int) -> Unit)? = null,
    onTapInlinePill: ((MarkdownPill) -> Unit)? = null,
    onTapBookmark: ((Block.Bookmark) -> Unit)? = null,
    onTapImage: ((Block.Image) -> Unit)? = null,
    onOpenCanvas: ((Block.Canvas) -> Unit)? = null,
    hiddenChildrenCount: Int = 0,
    isFirstInGroup: Boolean = false,
    isLastInGroup: Boolean = false,
    isSelectionMode: Boolean = false,
    isSelected: Boolean = false,
    onToggleSelection: (() -> Unit)? = null,
    onLongPressSelect: (() -> Unit)? = null,
    onMoveUp: (() -> Unit)? = null,
    onMoveDown: (() -> Unit)? = null,
    onHorizontalIndentDelta: ((Int) -> Unit)? = null,
) {
    var showTypeMenu by remember { mutableStateOf(value = false) }
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current

    if (showTypeMenu) {
        UniversalEditorBottomSheet(
            onDismiss = { showTypeMenu = false },
            headerTitle = stringResource(R.string.options),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
            ) {
                BLOCK_TYPE_MENU_OPTIONS.forEach { (typeKey, labelRes) ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable {
                                onUpdate(BlockOperations.convertBlockType(block, typeKey))
                                showTypeMenu = false
                            }
                            .padding(vertical = 10.dp, horizontal = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = stringResource(labelRes),
                            color = AppColors.TextPrimary,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                    HorizontalDivider(color = AppColors.BorderSubtle)
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .clickable {
                            onDelete()
                            showTypeMenu = false
                        }
                        .padding(vertical = 12.dp, horizontal = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = stringResource(R.string.action_delete_block),
                        color = AppColors.Danger,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }

    val isGrouped = !block.groupId.isNullOrBlank()
    val groupShape = remember(isGrouped, isFirstInGroup, isLastInGroup) {
        when {
            !isGrouped -> RoundedCornerShape(8.dp)
            isFirstInGroup && isLastInGroup -> RoundedCornerShape(10.dp)
            isFirstInGroup -> RoundedCornerShape(topStart = 10.dp, topEnd = 10.dp, bottomStart = 2.dp, bottomEnd = 2.dp)
            isLastInGroup -> RoundedCornerShape(topStart = 2.dp, topEnd = 2.dp, bottomStart = 10.dp, bottomEnd = 10.dp)
            else -> RoundedCornerShape(2.dp)
        }
    }

    val customBlockBg = remember(block.blockColor) {
        EditorColorPalette.resolveBackgroundColor(block.blockColor)
    }

    val containerModifier = remember(isGrouped, isSelected, customBlockBg, groupShape) {
        var mod: Modifier = Modifier
        if (isGrouped) {
            val bg = customBlockBg ?: AppColors.Surface.copy(alpha = 0.72f)
            mod = mod
                .clip(groupShape)
                .background(bg, groupShape)
                .border(1.dp, AppColors.BorderSubtle, groupShape)
                .padding(horizontal = 10.dp, vertical = 4.dp)
        } else if (customBlockBg != null) {
            mod = mod
                .clip(RoundedCornerShape(8.dp))
                .background(customBlockBg, RoundedCornerShape(8.dp))
                .padding(horizontal = 8.dp, vertical = 3.dp)
        }
        if (isSelected) {
            mod = mod
                .clip(RoundedCornerShape(8.dp))
                .background(AppColors.Accent.copy(alpha = 0.14f), RoundedCornerShape(8.dp))
                .border(1.dp, AppColors.Accent.copy(alpha = 0.55f), RoundedCornerShape(8.dp))
                .padding(horizontal = 4.dp, vertical = 2.dp)
        }
        mod
    }

    val stepYPx = with(density) { 36.dp.toPx() }
    val stepXPx = with(density) { 28.dp.toPx() }
    val currentIsSelectionMode by rememberUpdatedState(isSelectionMode)
    val currentIsSelected by rememberUpdatedState(isSelected)
    val currentOnToggleSelection by rememberUpdatedState(onToggleSelection)
    val currentOnLongPressSelect by rememberUpdatedState(onLongPressSelect)
    val currentOnMoveUp by rememberUpdatedState(onMoveUp)
    val currentOnMoveDown by rememberUpdatedState(onMoveDown)
    val currentOnHorizontalIndentDelta by rememberUpdatedState(onHorizontalIndentDelta)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .then(tourAnchorOf(block))
            .padding(
                start = (block.indentLevel * 18).dp,
                top = if (isGrouped && !isFirstInGroup) 0.dp else 2.dp,
                bottom = if (isGrouped && !isLastInGroup) 0.dp else 2.dp,
            )
            .then(containerModifier)
            .pointerInput(block.id, stepYPx, stepXPx) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    val touchSlop = viewConfiguration.touchSlop

                    if (currentIsSelectionMode) {
                        down.consume()
                        var isTap = true
                        var accumY = 0f
                        var accumX = 0f
                        while (true) {
                            val event = awaitPointerEvent(PointerEventPass.Initial)
                            val change = event.changes.firstOrNull { it.id == down.id }
                                ?: event.changes.firstOrNull()
                            event.changes.forEach { it.consume() }
                            if (change == null || !change.pressed) {
                                if (isTap) {
                                    currentOnToggleSelection?.invoke()
                                }
                                break
                            }
                            if ((change.position - down.position).getDistance() > touchSlop) {
                                isTap = false
                            }
                            if (!isTap && currentIsSelected) {
                                val delta = change.position - change.previousPosition
                                accumY += delta.y
                                accumX += delta.x
                                if (accumY <= -stepYPx) {
                                    accumY = 0f
                                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    currentOnMoveUp?.invoke()
                                } else if (accumY >= stepYPx) {
                                    accumY = 0f
                                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    currentOnMoveDown?.invoke()
                                }
                                if (accumX >= stepXPx) {
                                    accumX = 0f
                                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    currentOnHorizontalIndentDelta?.invoke(1)
                                } else if (accumX <= -stepXPx) {
                                    accumX = 0f
                                    haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    currentOnHorizontalIndentDelta?.invoke(-1)
                                }
                            }
                        }
                        return@awaitEachGesture
                    }

                    if (currentOnLongPressSelect == null) return@awaitEachGesture

                    var releasedOrMoved = false
                    val finishedBeforeTimeout = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
                        while (true) {
                            val event = awaitPointerEvent(PointerEventPass.Initial)
                            val change = event.changes.firstOrNull { it.id == down.id }
                                ?: event.changes.firstOrNull()
                            if (change == null || !change.pressed) {
                                releasedOrMoved = true
                                break
                            }
                            if ((change.position - down.position).getDistance() > touchSlop) {
                                releasedOrMoved = true
                                break
                            }
                        }
                        true
                    }

                    if (finishedBeforeTimeout == null && !releasedOrMoved) {
                        haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                        currentOnLongPressSelect?.invoke()
                        var accumY = 0f
                        var accumX = 0f
                        while (true) {
                            val event = awaitPointerEvent(PointerEventPass.Initial)
                            val change = event.changes.firstOrNull { it.id == down.id }
                                ?: event.changes.firstOrNull()
                            event.changes.forEach { it.consume() }
                            if (change == null || !change.pressed) break
                            val delta = change.position - change.previousPosition
                            accumY += delta.y
                            accumX += delta.x
                            if (accumY <= -stepYPx) {
                                accumY = 0f
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                currentOnMoveUp?.invoke()
                            } else if (accumY >= stepYPx) {
                                accumY = 0f
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                currentOnMoveDown?.invoke()
                            }
                            if (accumX >= stepXPx) {
                                accumX = 0f
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                currentOnHorizontalIndentDelta?.invoke(1)
                            } else if (accumX <= -stepXPx) {
                                accumX = 0f
                                haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                currentOnHorizontalIndentDelta?.invoke(-1)
                            }
                        }
                    }
                }
            },
        verticalAlignment = Alignment.Top,
    ) {
        // Multi-block selection checkbox (shown only when selection mode is active)
        if (isSelectionMode) {
            Box(
                modifier = Modifier
                    .padding(top = 3.dp, end = 8.dp)
                    .size(18.dp)
                    .clip(RoundedCornerShape(4.dp))
                    .background(
                        if (isSelected) AppColors.Accent else Color.Transparent,
                        RoundedCornerShape(4.dp),
                    )
                    .border(
                        1.5.dp,
                        if (isSelected) AppColors.Accent else AppColors.BorderHover,
                        RoundedCornerShape(4.dp),
                    ),
                contentAlignment = Alignment.Center,
            ) {
                if (isSelected) {
                    Icon(
                        imageVector = Icons.Default.Check,
                        contentDescription = null,
                        tint = AppColors.Background,
                        modifier = Modifier.size(13.dp),
                    )
                }
            }
        }

        // Body Representation
        Box(modifier = Modifier.weight(1f)) {
            when (block) {
                is Block.Paragraph,
                is Block.Heading,
                is Block.Todo,
                is Block.BulletList,
                is Block.NumberedList,
                is Block.AlphabeticList,
                is Block.RomanList,
                is Block.Quote,
                is Block.Callout,
                -> {
                    val blockSpans = remember(block) { BlockOperations.extractSpans(block) }
                    val plainText = remember(blockSpans) { blockSpans.toVisibleString() }
                    val trimmedUrl = remember(block, plainText) {
                        if (block is Block.Paragraph) {
                            plainText.trim().takeIf { candidate ->
                                !candidate.contains(' ') &&
                                    !candidate.contains('\n') &&
                                    (candidate.startsWith("https://", ignoreCase = true) ||
                                        candidate.startsWith("http://", ignoreCase = true))
                            }
                        } else {
                            null
                        }
                    }
                    val referencedObjects: List<PkmObject> = remember(blockSpans, plainText, allObjects, allTypes) {
                        findReferencedObjects(blockSpans, plainText, allObjects, allTypes)
                    }
                    val referencedAudioObjects = remember(referencedObjects) {
                        referencedObjects.filter {
                            (it.typeId == "audio" || it.typeId == "type_audio") &&
                                !resolveAudioAssetId(it).isNullOrBlank()
                        }
                    }
                    val referencedImageObjects = remember(referencedObjects) {
                        referencedObjects.filter {
                            (it.typeId == "image" || it.typeId == "type_image") &&
                                !resolveImageAssetId(it).isNullOrBlank()
                        }
                    }

                    val placeholderText = when (block) {
                        is Block.Heading -> stringResource(R.string.placeholder_heading, block.level.name)
                        is Block.Todo -> stringResource(R.string.placeholder_todo)
                        is Block.BulletList -> stringResource(R.string.placeholder_bullet)
                        is Block.NumberedList -> stringResource(R.string.placeholder_numbered)
                        is Block.AlphabeticList -> stringResource(R.string.placeholder_alphabetic)
                        is Block.RomanList -> stringResource(R.string.placeholder_roman)
                        is Block.Quote -> stringResource(R.string.placeholder_quote)
                        is Block.Callout -> stringResource(R.string.placeholder_callout)
                        else -> if (isGrouped) {
                            stringResource(R.string.placeholder_group)
                        } else {
                            stringResource(R.string.placeholder_default)
                        }
                    }

                    val blockTextStyle = when (block) {
                        is Block.Heading -> {
                            val (fontSize, weight) = when (block.level) {
                                HeadingLevel.H1 -> 24.sp to FontWeight.Bold
                                HeadingLevel.H2 -> 18.sp to FontWeight.Bold
                                HeadingLevel.H3 -> 16.sp to FontWeight.Bold
                                HeadingLevel.H4 -> 15.sp to FontWeight.SemiBold
                            }
                            TextStyle(
                                fontSize = fontSize,
                                fontWeight = weight,
                                color = AppColors.TextPrimary,
                                lineHeight = (fontSize.value * BODY_LINE_FACTOR).sp,
                            )
                        }
                        is Block.Todo -> TextStyle(
                            fontSize = 15.sp,
                            color = if (block.checked) AppColors.TextTertiary else AppColors.TextPrimary,
                            textDecoration = if (block.checked) TextDecoration.LineThrough else TextDecoration.None,
                            lineHeight = BodyLineHeight,
                        )
                        is Block.Callout -> TextStyle(
                            fontSize = 14.sp,
                            color = AppColors.TextPrimary,
                            lineHeight = (14 * BODY_LINE_FACTOR).sp,
                        )
                        else -> TextStyle(
                            fontSize = 15.sp,
                            color = AppColors.TextPrimary,
                            lineHeight = BodyLineHeight,
                        )
                    }

                    val rowModifier = when (block) {
                        is Block.Todo -> Modifier
                            .fillMaxWidth()
                            .padding(top = 2.dp, bottom = 2.dp)
                        is Block.Quote -> Modifier
                            .fillMaxWidth()
                            .padding(vertical = 2.dp)
                        is Block.Callout -> Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(
                                customBlockBg ?: AppColors.CalloutBackground,
                                RoundedCornerShape(14.dp),
                            )
                            .border(1.dp, AppColors.CalloutBorder, RoundedCornerShape(14.dp))
                            .padding(12.dp)
                        else -> Modifier.fillMaxWidth()
                    }

                    val verticalAlign = Alignment.Top

                    Column(modifier = Modifier.fillMaxWidth()) {
                        val isTodo = block is Block.Todo
                        val isTodoChecked = if (block is Block.Todo) block.checked else false
                        val canIndentBlock = BlockOperations.canIndent(block)
                        val canSwipeBlock = !isSelectionMode && (!isFocused || isTodo)

                        val onSwipeRightAction: (() -> Unit)? = when {
                            isTodo -> { { onUpdate(block.copy(checked = !isTodoChecked)) } }
                            !isFocused && canIndentBlock -> { { onHorizontalIndentDelta?.invoke(1) } }
                            else -> null
                        }

                        val onSwipeLeftAction: (() -> Unit)? = when {
                            isTodo && block.indentLevel > 0 -> { { onHorizontalIndentDelta?.invoke(-1) } }
                            !isFocused && canIndentBlock && block.indentLevel > 0 -> { { onHorizontalIndentDelta?.invoke(-1) } }
                            else -> null
                        }

                        SubtleSwipeActionBox(
                            modifier = Modifier.fillMaxWidth(),
                            enabled = canSwipeBlock && (onSwipeRightAction != null || onSwipeLeftAction != null),
                            shape = if (block is Block.Callout) RoundedCornerShape(8.dp) else RoundedCornerShape(4.dp),
                            thresholdDp = 44.dp,
                            maxTravelDp = 64.dp,
                            edgeDeadZoneDp = 28.dp,
                            onSwipeRight = onSwipeRightAction,
                            swipeRightIcon = if (isTodo) {
                                if (isTodoChecked) Icons.Default.RadioButtonUnchecked else Icons.Default.Check
                            } else {
                                Icons.AutoMirrored.Filled.FormatIndentIncrease
                            },
                            swipeRightColor = if (isTodo && isTodoChecked) AppColors.TextSecondary else AppColors.Accent,
                            swipeRightBackground = if (isTodo && isTodoChecked) AppColors.SurfaceElevated else AppColors.Accent.copy(alpha = 0.16f),
                            swipeRightLabel = if (isTodo) {
                                if (isTodoChecked) stringResource(R.string.action_swipe_uncomplete) else stringResource(R.string.action_swipe_complete)
                            } else {
                                stringResource(R.string.action_swipe_indent)
                            },
                            onSwipeLeft = onSwipeLeftAction,
                            swipeLeftIcon = Icons.AutoMirrored.Filled.FormatIndentDecrease,
                            swipeLeftColor = AppColors.TextSecondary,
                            swipeLeftBackground = AppColors.SurfaceElevated,
                            swipeLeftLabel = stringResource(R.string.action_swipe_outdent),
                        ) {
                            Row(
                                modifier = rowModifier,
                                verticalAlignment = verticalAlign,
                            ) {
                                when (block) {
                                    is Block.Todo -> {
                                        Box(
                                            modifier = Modifier.height(24.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            TodoCheckBox(
                                                checked = block.checked,
                                                onToggle = { onUpdate(block.copy(checked = !block.checked)) },
                                            )
                                        }
                                        Spacer(modifier = Modifier.width(10.dp))
                                    }
                                    is Block.BulletList -> {
                                        Box(
                                            modifier = Modifier
                                                .height(24.dp)
                                                .padding(start = 4.dp, end = 10.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(5.dp)
                                                    .background(AppColors.TextPrimary, CircleShape),
                                            )
                                        }
                                    }
                                    is Block.NumberedList -> {
                                        Box(
                                            modifier = Modifier
                                                .height(24.dp)
                                                .padding(end = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text(
                                                text = "${block.number}.",
                                                fontFamily = org.yaop.ui.theme.AppFonts.PlexMono,
                                                fontSize = 13.sp,
                                                color = AppColors.TextSecondary,
                                                style = TextStyle(
                                                    platformStyle = PlatformTextStyle(includeFontPadding = false),
                                                    lineHeight = BodyLineHeight,
                                                    lineHeightStyle = LineHeightStyle(
                                                        alignment = LineHeightStyle.Alignment.Center,
                                                        trim = LineHeightStyle.Trim.None,
                                                    ),
                                                ),
                                            )
                                        }
                                    }
                                    is Block.AlphabeticList -> {
                                        Box(
                                            modifier = Modifier
                                                .height(24.dp)
                                                .padding(end = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text(
                                                text = "${block.number.toAlphabetic()}.",
                                                fontFamily = org.yaop.ui.theme.AppFonts.PlexMono,
                                                fontSize = 13.sp,
                                                color = AppColors.TextSecondary,
                                                style = TextStyle(
                                                    platformStyle = PlatformTextStyle(includeFontPadding = false),
                                                    lineHeight = BodyLineHeight,
                                                    lineHeightStyle = LineHeightStyle(
                                                        alignment = LineHeightStyle.Alignment.Center,
                                                        trim = LineHeightStyle.Trim.None,
                                                    ),
                                                ),
                                            )
                                        }
                                    }
                                    is Block.RomanList -> {
                                        Box(
                                            modifier = Modifier
                                                .height(24.dp)
                                                .padding(end = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text(
                                                text = "${block.number.toRoman()}.",
                                                fontFamily = org.yaop.ui.theme.AppFonts.PlexMono,
                                                fontSize = 13.sp,
                                                color = AppColors.TextSecondary,
                                                style = TextStyle(
                                                    platformStyle = PlatformTextStyle(includeFontPadding = false),
                                                    lineHeight = BodyLineHeight,
                                                    lineHeightStyle = LineHeightStyle(
                                                        alignment = LineHeightStyle.Alignment.Center,
                                                        trim = LineHeightStyle.Trim.None,
                                                    ),
                                                ),
                                            )
                                        }
                                    }
                                    is Block.Quote -> {
                                        Box(
                                            modifier = Modifier.height(24.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .width(3.dp)
                                                    .height(18.dp)
                                                    .background(AppColors.Ice, RoundedCornerShape(2.dp)),
                                            )
                                        }
                                        Spacer(modifier = Modifier.width(12.dp))
                                    }
                                    is Block.Callout -> {
                                        Box(
                                            modifier = Modifier
                                                .height(22.dp)
                                                .padding(end = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text(
                                                text = block.emoji,
                                                fontSize = 18.sp,
                                                modifier = Modifier.clickable {
                                                    val idx = CALLOUT_EMOJIS.indexOf(block.emoji)
                                                    val nextEmoji = CALLOUT_EMOJIS[(idx + 1) % CALLOUT_EMOJIS.size]
                                                    onUpdate(block.copy(emoji = nextEmoji))
                                                },
                                            )
                                        }
                                    }
                                    else -> Unit
                                }

                                BlockTextField(
                                    modifier = Modifier.weight(1f).fillMaxWidth(),
                                    text = plainText,
                                    onTextChange = onTextChange,
                                    spans = blockSpans,
                                    onSpansChange = onSpansChange,
                                    placeholder = placeholderText,
                                    textStyle = blockTextStyle,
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
                                    enabled = !isSelectionMode,
                                )
                            }
                        }
                        if (trimmedUrl != null) {
                            Spacer(modifier = Modifier.height(6.dp))
                            LinkPreviewCard(url = trimmedUrl)
                        }
                        for (audioObj in referencedAudioObjects) {
                            val audioAssetId = resolveAudioAssetId(audioObj).orEmpty()
                            if (audioAssetId.isNotBlank()) {
                                val audioDur = extractAudioDurationSeconds(audioObj).coerceAtLeast(1)
                                Spacer(modifier = Modifier.height(6.dp))
                                AudioBlockView(
                                    block = Block.Audio(
                                        id = "${block.id}_ref_${audioObj.id}",
                                        assetId = audioAssetId,
                                        durationSeconds = audioDur,
                                        caption = audioObj.title,
                                    ),
                                    onRecordingFinished = { _, _ -> },
                                    refreshKey = audioAssetId in mediaRefreshKeys,
                                    audioTitle = audioObj.plainTitle,
                                    onOpenAudioObject = if (onNavigateToObject != null) ({ onNavigateToObject(audioObj.id) }) else null,
                                )
                            }
                        }
                        for (imageObj in referencedImageObjects) {
                            val imageAssetId = resolveImageAssetId(imageObj).orEmpty()
                            if (imageAssetId.isNotBlank()) {
                                Spacer(modifier = Modifier.height(8.dp))
                                ReferencedImageBlockView(
                                    imageObject = imageObj,
                                    assetId = imageAssetId,
                                    refreshKey = imageAssetId in mediaRefreshKeys,
                                    onTapImage = if (onTapImage != null) {
                                        {
                                            onTapImage(
                                                Block.Image(
                                                    id = "${block.id}_ref_${imageObj.id}",
                                                    assetId = imageAssetId,
                                                    caption = imageObj.title,
                                                ),
                                            )
                                        }
                                    } else null,
                                    onOpenImageObject = if (onNavigateToObject != null) ({ onNavigateToObject(imageObj.id) }) else null,
                                )
                            }
                        }
                    }
                }

                is Block.Bookmark -> {
                    BookmarkBlockView(
                        block = block,
                        onTap = {
                            if (onTapBookmark != null) {
                                onTapBookmark(block)
                            }
                        },
                    )
                }

                is Block.Code -> {
                    CodeBlockView(
                        block = block,
                        focusRequester = focusRequester,
                        onFocusGained = onFocusGained,
                        onUpdate = onUpdate,
                        onDelete = onDelete,
                        onExitBlock = onExitSpecialBlock,
                    )
                }

                is Block.Math -> {
                    MathBlockView(
                        block = block,
                        focusRequester = focusRequester,
                        isFocused = isFocused,
                        onFocusGained = onFocusGained,
                        onFocusCleared = onFocusCleared,
                        onUpdate = onUpdate,
                        onExitBlock = onExitSpecialBlock,
                    )
                }

                is Block.Table -> {
                    TableBlockView(
                        block = block,
                        onUpdate = onUpdate,
                        onFocusGained = onFocusGained,
                        onActiveColumnChange = onActiveTableColumnChange,
                    )
                }

                is Block.Divider -> {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        HorizontalDivider(
                            modifier = Modifier.weight(1f),
                            color = AppColors.BorderSubtle,
                            thickness = 1.dp,
                        )
                    }
                }

                is Block.Toggle -> {
                    ToggleBlockView(
                        block = block,
                        enabled = !isSelectionMode,
                        hiddenChildrenCount = hiddenChildrenCount,
                        focusRequester = focusRequester,
                        onFocusGained = onFocusGained,
                        onUpdate = onUpdate,
                        onTextChange = onTextChange,
                        onSpansChange = onSpansChange,
                        onEnterPressed = onEnterPressed,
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
                        textSyncRevision = textSyncRevision,
                        onCursorOffsetConsumed = onCursorOffsetConsumed,
                    )
                }

                is Block.Image -> {
                    ImageBlockView(
                        block = block,
                        refreshKey = block.assetId in mediaRefreshKeys,
                        onTapImage = if (onTapImage != null) ({ onTapImage(block) }) else null,
                    )
                }

                is Block.Audio -> {
                    val linkedAudioObj = remember(block.assetId, allObjects) {
                        if (block.assetId.isBlank()) {
                            null
                        } else {
                            allObjects.find {
                                (it.typeId == "audio" || it.typeId == "type_audio") &&
                                    resolveAudioAssetId(it) == block.assetId
                            }
                        }
                    }
                    val resolvedAudioTitle = linkedAudioObj?.plainTitle?.takeIf { it.isNotBlank() }
                        ?: block.caption.toPlainText().takeIf { it.isNotBlank() }
                    val effectiveBlock = remember(block, linkedAudioObj) {
                        val objDur = linkedAudioObj?.let { extractAudioDurationSeconds(it) } ?: 0
                        if (objDur > 0 && objDur != block.durationSeconds) {
                            block.copy(durationSeconds = objDur)
                        } else {
                            block
                        }
                    }
                    AudioBlockView(
                        block = effectiveBlock,
                        onRecordingFinished = { bytes, durationSeconds ->
                            onAudioRecorded?.invoke(block.id, bytes, durationSeconds)
                        },
                        refreshKey = block.assetId in mediaRefreshKeys,
                        audioTitle = resolvedAudioTitle,
                        onOpenAudioObject = linkedAudioObj?.let { audioObj ->
                            if (onNavigateToObject != null) ({ onNavigateToObject(audioObj.id) }) else null
                        },
                    )
                }

                is Block.Pdf -> {
                    PdfBlockView(block = block, refreshKey = block.assetId in mediaRefreshKeys)
                }

                is Block.ObjectEmbed -> {
                    val targetObj = allObjects.find { obj -> obj.id == block.targetObjectId }
                    val targetType = allTypes.find { type -> type.id == targetObj?.typeId }
                    val targetAudioAssetId = targetObj?.let { resolveAudioAssetId(it) }
                    val targetImageAssetId = targetObj?.let { resolveImageAssetId(it) }
                    if (targetObj != null && !targetImageAssetId.isNullOrBlank()) {
                        ReferencedImageBlockView(
                            imageObject = targetObj,
                            assetId = targetImageAssetId,
                            refreshKey = targetImageAssetId in mediaRefreshKeys,
                            onTapImage = if (onTapImage != null) {
                                {
                                    onTapImage(
                                        Block.Image(
                                            id = block.id,
                                            assetId = targetImageAssetId,
                                            caption = targetObj.title,
                                        ),
                                    )
                                }
                            } else null,
                            onOpenImageObject = if (onNavigateToObject != null) ({ onNavigateToObject(targetObj.id) }) else null,
                        )
                    } else if (targetObj != null && !targetAudioAssetId.isNullOrBlank()) {
                        AudioBlockView(
                            block = Block.Audio(
                                id = block.id,
                                assetId = targetAudioAssetId,
                                durationSeconds = extractAudioDurationSeconds(targetObj).coerceAtLeast(1),
                                caption = targetObj.title,
                            ),
                            onRecordingFinished = { _, _ -> },
                            refreshKey = targetAudioAssetId in mediaRefreshKeys,
                            audioTitle = targetObj.plainTitle,
                            onOpenAudioObject = if (onNavigateToObject != null) ({ onNavigateToObject(targetObj.id) }) else null,
                        )
                    } else {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(AppColors.SurfaceElevated, RoundedCornerShape(8.dp))
                                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(8.dp))
                                .clickable { onNavigateToObject?.invoke(block.targetObjectId) }
                                .padding(12.dp),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                if (targetObj?.icon?.emoji != null) {
                                    Text(text = targetObj.icon.emoji, fontSize = 16.sp)
                                } else {
                                    Icon(
                                        Icons.Default.AlternateEmail,
                                        contentDescription = null,
                                        tint = AppColors.Accent,
                                        modifier = Modifier.size(16.dp),
                                    )
                                }
                                Spacer(modifier = Modifier.width(8.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = targetObj?.plainTitle?.ifBlank { null }
                                            ?: stringResource(R.string.linked_object_prefix, "${block.targetObjectId.take(8)}…"),
                                        fontSize = 14.sp,
                                        color = AppColors.Accent,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    targetType?.let { type ->
                                        Text(
                                            text = type.name,
                                            fontSize = 11.sp,
                                            color = AppColors.TextSecondary,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                is Block.Canvas -> {
                    CanvasInlineBlockView(
                        block = block,
                        onOpenCanvas = { onOpenCanvas?.invoke(block) },
                    )
                }
            }
        }
    }
}

/**
 * Inline presentation of a [Block.Canvas] on a document page.
 */
@Composable
private fun CanvasInlineBlockView(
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
private fun BookmarkBlockView(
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
private fun ToggleBlockView(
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
private fun TodoCheckBox(checked: Boolean, onToggle: () -> Unit) {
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

/** The welcome tour spotlights the seeded web card and the first line of the welcome note. */
private fun tourAnchorOf(block: Block): Modifier = when {
    block is Block.Bookmark && block.targetObjectId == TourIds.WEB -> Modifier.tourAnchor(TourAnchor.WEB_CARD)
    block.id == TourIds.WELCOME_FIRST_BLOCK -> Modifier.tourAnchor(TourAnchor.EDITOR_BODY)
    else -> Modifier
}
