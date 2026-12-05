package org.yaop.ui.editor

// The rich-text field every text block uses, with inline pills and backspace handling.

import android.view.KeyEvent as AndroidKeyEvent
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import org.yaop.ui.common.SubtleSwipeActionBox
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.InterceptPlatformTextInput
import androidx.compose.ui.platform.PlatformTextInputInterceptor
import androidx.compose.ui.platform.PlatformTextInputMethodRequest
import androidx.compose.ui.platform.PlatformTextInputSession
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.isSpecified
import androidx.compose.ui.unit.sp
import org.yaop.core.model.PkmObject
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.ObjectType
import org.yaop.core.model.RichSpanEngine
import org.yaop.core.model.toVisibleString
import org.yaop.ui.theme.AppColors

/**
 * Pure WYSIWYG rich-text field backed by structured [InlineSpan] runs and [RichSpanVisualTransformation].
 * Uses 1-to-1 character offset mapping (`OffsetMapping.Identity`) so cursor movement and selection
 * are always exact while zero raw Markdown characters appear on screen.
 */
@Composable
fun BlockTextField(
    text: String,
    onTextChange: (String) -> Unit,
    placeholder: String,
    textStyle: TextStyle,
    focusRequester: FocusRequester,
    onFocusGained: () -> Unit,
    modifier: Modifier = Modifier,
    spans: List<InlineSpan>? = null,
    onSpansChange: ((List<InlineSpan>, Int) -> List<InlineSpan>?)? = null,
    onEnter: ((beforeText: String, afterText: String) -> Unit)? = null,
    onEnterAtOffset: ((Int) -> Unit)? = null,
    onBackspaceOnEmpty: (() -> Unit)? = null,
    isMultiline: Boolean = false,
    allObjects: List<PkmObject> = emptyList(),
    allTypes: List<ObjectType> = emptyList(),
    tagColors: Map<String, String> = emptyMap(),
    onNavigateToObject: ((String) -> Unit)? = null,
    onNavigateToTag: ((String) -> Unit)? = null,
    onNavigateToDate: ((java.time.LocalDate) -> Unit)? = null,
    onTapInlinePill: ((MarkdownPill) -> Unit)? = null,
    activeTypingFormats: Set<String>? = null,
    activeTextColor: String? = null,
    activeBgColor: String? = null,
    hasExplicitTextColor: Boolean = false,
    hasExplicitBgColor: Boolean = false,
    onCursorMoved: (() -> Unit)? = null,
    onSelectionChange: ((TextRange) -> Unit)? = null,
    requestedCursorOffset: Int? = null,
    externalTextRevision: Int = 0,
    onCursorOffsetConsumed: (() -> Unit)? = null,
    // False while blocks are being selected: the field's own long-press text selection would
    // otherwise take focus back and reopen the keyboard.
    enabled: Boolean = true,
) {
    val effectiveSpans = remember(spans, text) {
        spans ?: RichSpanEngine.fromLegacyMarkdown(text)
    }
    // Callers already pass the visible text alongside structured spans; avoid rebuilding it with
    // an O(n) `toVisibleString()` copy on every recomposition.
    val visibleText = text

    var localSpans by remember { mutableStateOf(effectiveSpans) }
    var lastEmittedText by remember { mutableStateOf(visibleText) }
    var textFieldValue by remember {
        mutableStateOf(TextFieldValue(visibleText, TextRange(visibleText.length)))
    }
    // Prefix just stripped by a block-start Markdown shortcut (`- `, `[] `, `> `, …).
    // Hardware keyboards / fast IME commits can emit the next keystroke against the IME's
    // pre-reset buffer before Compose flushes the cleared TextFieldValue back to InputConnection.
    var pendingStrippedPrefix by remember { mutableStateOf<String?>(null) }
    var isFieldFocused by remember { mutableStateOf(false) }
    var textLayoutResult by remember { mutableStateOf<TextLayoutResult?>(null) }
    var lastAppliedExternalRevision by remember { mutableIntStateOf(externalTextRevision) }

    val hasRichStyling = remember(localSpans, spans) {
        if (spans != null) MarkdownRenderer.hasRichStylingOrPills(localSpans) else true
    }

    val resolvedTagColors = remember(tagColors, allObjects, hasRichStyling) {
        if (!hasRichStyling) {
            emptyMap()
        } else if (tagColors.isNotEmpty()) {
            tagColors
        } else {
            buildMap {
                for (obj in allObjects) {
                    val hex = obj.icon?.colorHex
                    if (!hex.isNullOrBlank()) {
                        val key = obj.plainTitle.trim().lowercase()
                        if (key.isNotEmpty()) {
                            put(key, hex)
                        }
                    }
                }
            }
        }
    }

    val render = remember(localSpans, textFieldValue.text, spans, hasRichStyling, resolvedTagColors) {
        if (spans != null) {
            if (!hasRichStyling) {
                MarkdownRender(
                    text = AnnotatedString(textFieldValue.text),
                    offsetMapping = OffsetMapping.Identity,
                    pills = emptyList(),
                )
            } else {
                MarkdownRenderer.renderSpans(localSpans, resolvedTagColors)
            }
        } else {
            MarkdownRenderer.render(textFieldValue.text, resolvedTagColors)
        }
    }

    val currentRender by rememberUpdatedState(render)
    val currentAllObjects by rememberUpdatedState(allObjects)
    val currentAllTypes by rememberUpdatedState(allTypes)
    val currentOnNavigateToObject by rememberUpdatedState(onNavigateToObject)
    val currentOnNavigateToTag by rememberUpdatedState(onNavigateToTag)
    val currentOnNavigateToDate by rememberUpdatedState(onNavigateToDate)
    val currentOnTapInlinePill by rememberUpdatedState(onTapInlinePill)

    val visualTransformation = remember(localSpans, spans, hasRichStyling, resolvedTagColors, render.text) {
        if (spans != null) {
            if (!hasRichStyling) {
                VisualTransformation.None
            } else {
                RichSpanVisualTransformation(
                    spans = localSpans,
                    tagColors = resolvedTagColors,
                    preRenderedText = render.text,
                )
            }
        } else {
            MarkdownVisualTransformation(resolvedTagColors)
        }
    }

    LaunchedEffect(visibleText, effectiveSpans, requestedCursorOffset, externalTextRevision) {
        val targetOffset = requestedCursorOffset?.coerceIn(0, visibleText.length)
        if (targetOffset != null) {
            // Explicit programmatic caret move (new block, toolbar insert, undo/redo). Apply the
            // parent text once and let the IME continue from there.
            localSpans = effectiveSpans
            val nextSelection = TextRange(targetOffset)
            lastEmittedText = visibleText
            lastAppliedExternalRevision = externalTextRevision
            textFieldValue = TextFieldValue(
                text = visibleText,
                selection = nextSelection,
                composition = null,
            )
            onSelectionChange?.invoke(nextSelection)
            onCursorOffsetConsumed?.invoke()
        } else if (visibleText == textFieldValue.text) {
            // Parent caught up with what this field already shows; refresh styles only.
            localSpans = effectiveSpans
            lastAppliedExternalRevision = externalTextRevision
        } else if (!isFieldFocused || externalTextRevision != lastAppliedExternalRevision) {
            // External update while the field is not being edited (remote sync, block conversion),
            // or an explicit rewrite from the editor (Enter split, undo, redo). Safe to replace the
            // whole value.
            localSpans = effectiveSpans
            val previous = textFieldValue
            val nextSelection = TextRange(
                previous.selection.start.coerceIn(0, visibleText.length),
                previous.selection.end.coerceIn(0, visibleText.length),
            )
            lastEmittedText = visibleText
            lastAppliedExternalRevision = externalTextRevision
            textFieldValue = TextFieldValue(
                text = visibleText,
                selection = nextSelection,
                composition = null,
            )
            onSelectionChange?.invoke(nextSelection)
        }
        // While focused, the IME owns the text. The parent snapshot can be older than the field
        // (typing is batched by 180 ms), so applying it here would delete recent keystrokes and
        // corrupt words. Wait until the parent catches up, the field loses focus, or the editor
        // explicitly bumps [externalTextRevision].
    }

    // The IME reports Backspace as an InputConnection edit command, not as a Compose key event.
    // Wrap the connection so a Backspace at offset 0 can demote/delete the block even when the
    // field is empty (where there is no text change and onValueChange would never fire).
    val currentValue by rememberUpdatedState(textFieldValue)
    val currentIsFieldFocused by rememberUpdatedState(isFieldFocused)
    // Set by the pill handler of the text during a touch, read by the tap-to-focus one around it.
    val pillTouched = remember { booleanArrayOf(false) }
    val currentEnabled by rememberUpdatedState(enabled)
    val currentOnFocusGained by rememberUpdatedState(onFocusGained)
    val currentOnBackspaceOnEmpty by rememberUpdatedState(onBackspaceOnEmpty)
    val backspaceInterceptor = remember {
        BackspaceTextInputInterceptor(
            shouldHandleBackspace = {
                val value = currentValue
                currentOnBackspaceOnEmpty != null &&
                    value.composition == null &&
                    value.selection.collapsed &&
                    value.selection.start == 0
            },
            onBackspace = { currentOnBackspaceOnEmpty?.invoke() },
        )
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .onPreviewKeyEvent { event ->
                // Hardware keyboards (and some IMEs) deliver Backspace as a real key event.
                val isBackspaceKeyDown = event.type == KeyEventType.KeyDown && event.key == Key.Backspace
                val isCaretAtStart = textFieldValue.selection.collapsed && textFieldValue.selection.start == 0
                if (isBackspaceKeyDown && isCaretAtStart && onBackspaceOnEmpty != null) {
                    onBackspaceOnEmpty()
                    true
                } else {
                    false
                }
            }
            // Taps on an empty block's padding/placeholder never reach the clickable below (the
            // BasicTextField swallows them), so such a block could not be focused. Request focus
            // only for plain TAPS: requesting it on touch-down broke the swipe-to-indent gesture,
            // because focusing the block disables SubtleSwipeActionBox mid-gesture and cancels
            // the swipe.
            .pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    // Selection mode already owns this gesture (the block row consumed it).
                    if (down.isConsumed || !currentEnabled) return@awaitEachGesture
                    pillTouched[0] = false
                    var isTap = true
                    while (true) {
                        val event = awaitPointerEvent(PointerEventPass.Initial)
                        val change = event.changes.firstOrNull { it.id == down.id }
                            ?: event.changes.firstOrNull()
                        if (change == null || !change.pressed) {
                            // A long press (block selection) or a tap on a pill is not a tap on
                            // the text: focusing here would reopen the keyboard.
                            isTap = isTap && change != null && !change.isConsumed && !pillTouched[0] &&
                                change.uptimeMillis - down.uptimeMillis < viewConfiguration.longPressTimeoutMillis
                            break
                        }
                        if ((change.position - down.position).getDistance() > viewConfiguration.touchSlop) {
                            isTap = false
                            break
                        }
                    }
                    if (isTap && !currentIsFieldFocused) {
                        runCatching { focusRequester.requestFocus() }
                        currentOnFocusGained()
                    }
                }
            }
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
            ) {
                // Only request focus when the tap lands on the surrounding padding. The inner
                // BasicTextField handles taps on the text itself and places the native IME caret
                // exactly where the user tapped; never force the caret to the end here.
                if (enabled) {
                    focusRequester.requestFocus()
                    onFocusGained()
                }
            },
    ) {
        InterceptPlatformTextInput(interceptor = backspaceInterceptor) {
        BasicTextField(
            enabled = enabled,
            value = textFieldValue,
            onValueChange = { rawNewValue ->
                val strippedPrefix = pendingStrippedPrefix
                val newValue = if (strippedPrefix != null && rawNewValue.text.startsWith(strippedPrefix)) {
                    val cut = strippedPrefix.length
                    val trimmed = rawNewValue.text.substring(cut)
                    rawNewValue.copy(
                        text = trimmed,
                        selection = TextRange(
                            (rawNewValue.selection.start - cut).coerceIn(0, trimmed.length),
                            (rawNewValue.selection.end - cut).coerceIn(0, trimmed.length),
                        ),
                        composition = null,
                    )
                } else {
                    if (strippedPrefix != null) pendingStrippedPrefix = null
                    rawNewValue
                }
                val oldText = textFieldValue.text
                val oldSelection = textFieldValue.selection
                // Fast newline detection for the common single-character insertion (Enter key).
                // Only fall back to counting newlines for multi-character edits (paste, IME commit).
                val insertedNewline = if (newValue.text.length == oldText.length + 1) {
                    val caret = newValue.selection.start
                    caret in 1..newValue.text.length && newValue.text[caret - 1] == '\n'
                } else {
                    newValue.text.count { it == '\n' } > oldText.count { it == '\n' }
                }
                val hasNewlineAdded = (!isMultiline) && (onEnter != null || onEnterAtOffset != null) &&
                    insertedNewline
                if (hasNewlineAdded) {
                    pendingStrippedPrefix = null
                    val insertedAt = (newValue.selection.start - 1).coerceIn(0, oldText.length)
                    val before = oldText.substring(0, insertedAt)
                    val after = oldText.substring(insertedAt)
                    lastEmittedText = before
                    textFieldValue = TextFieldValue(
                        text = before,
                        selection = TextRange(before.length),
                        composition = null,
                    )
                    if (onEnterAtOffset != null) {
                        onEnterAtOffset.invoke(insertedAt)
                    } else {
                        onEnter?.invoke(before, after)
                    }
                    return@BasicTextField
                }

                if (spans != null && onSpansChange != null) {
                    if (newValue.text != oldText) {
                        val (updatedSpans, nextCaret) = RichSpanEngine.applyTextEdit(
                            oldSpans = localSpans,
                            oldText = oldText,
                            newText = newValue.text,
                            newCaret = newValue.selection.start,
                            activeFormats = activeTypingFormats,
                            activeTextColor = activeTextColor,
                            activeBgColor = activeBgColor,
                            hasExplicitTextColor = hasExplicitTextColor,
                            hasExplicitBgColor = hasExplicitBgColor,
                        )
                        localSpans = updatedSpans
                        val updatedVisible = updatedSpans.toVisibleString()
                        if (updatedVisible == newValue.text) {
                            // Preserve newValue (including IME composition & exact selection) untouched
                            // so Android's InputMethodManager never restarts or stutters while typing!
                            lastEmittedText = newValue.text
                            textFieldValue = newValue
                            val rewrittenSpans = onSpansChange(updatedSpans, newValue.selection.start)
                            if (rewrittenSpans != null) {
                                localSpans = rewrittenSpans
                                val rewrittenVisible = rewrittenSpans.toVisibleString()
                                if (updatedVisible.length > rewrittenVisible.length && updatedVisible.endsWith(rewrittenVisible)) {
                                    pendingStrippedPrefix = updatedVisible.substring(0, updatedVisible.length - rewrittenVisible.length)
                                }
                                val nextSel = TextRange(rewrittenVisible.length)
                                lastEmittedText = rewrittenVisible
                                textFieldValue = TextFieldValue(
                                    text = rewrittenVisible,
                                    selection = nextSel,
                                    composition = null,
                                )
                                onSelectionChange?.invoke(nextSel)
                            } else if (newValue.selection != oldSelection) {
                                onSelectionChange?.invoke(newValue.selection)
                            }
                        } else {
                            // Only differs when an atomic pill (Mention, Tag, Date) was deleted as a unit
                            val safeSelection = TextRange(nextCaret.coerceIn(0, updatedVisible.length))
                            lastEmittedText = updatedVisible
                            textFieldValue = TextFieldValue(
                                text = updatedVisible,
                                selection = safeSelection,
                                composition = null,
                            )
                            val rewrittenSpans = onSpansChange(updatedSpans, safeSelection.start)
                            if (rewrittenSpans != null) {
                                localSpans = rewrittenSpans
                                val rewrittenVisible = rewrittenSpans.toVisibleString()
                                if (updatedVisible.length > rewrittenVisible.length && updatedVisible.endsWith(rewrittenVisible)) {
                                    pendingStrippedPrefix = updatedVisible.substring(0, updatedVisible.length - rewrittenVisible.length)
                                }
                                val nextSel = TextRange(rewrittenVisible.length)
                                lastEmittedText = rewrittenVisible
                                textFieldValue = TextFieldValue(
                                    text = rewrittenVisible,
                                    selection = nextSel,
                                    composition = null,
                                )
                                onSelectionChange?.invoke(nextSel)
                            } else {
                                onSelectionChange?.invoke(safeSelection)
                            }
                        }
                    } else {
                        textFieldValue = newValue
                        if (newValue.selection != oldSelection) {
                            onSelectionChange?.invoke(newValue.selection)
                            onCursorMoved?.invoke()
                        }
                    }
                    return@BasicTextField
                }

                lastEmittedText = newValue.text
                textFieldValue = newValue
                if (newValue.text != oldText) {
                    onTextChange(newValue.text)
                }
                if (newValue.selection != oldSelection) {
                    onSelectionChange?.invoke(newValue.selection)
                }
            },
            onTextLayout = { textLayoutResult = it },
            textStyle = textStyle.copy(
                lineHeight = if (textStyle.lineHeight.isSpecified && textStyle.lineHeight.value > 0) {
                    textStyle.lineHeight
                } else {
                    (textStyle.fontSize.value * 1.45f).sp
                },
                platformStyle = PlatformTextStyle(includeFontPadding = false),
                lineHeightStyle = LineHeightStyle(
                    alignment = LineHeightStyle.Alignment.Center,
                    trim = LineHeightStyle.Trim.None,
                ),
            ),
            cursorBrush = SolidColor(AppColors.Accent),
            modifier = Modifier
                .fillMaxWidth()
                // Empty blocks have a zero-height text layout; without a minimum the tap lands
                // outside the field and the block never receives focus (keyboard stays closed).
                .heightIn(min = 24.dp)
                .padding(horizontal = 3.dp)
                .focusRequester(focusRequester)
                .onFocusChanged { state ->
                    isFieldFocused = state.isFocused
                    if (state.isFocused) {
                        onFocusGained()
                        onSelectionChange?.invoke(textFieldValue.selection)
                    }
                }
                .drawBehind {
                    val layout = textLayoutResult ?: return@drawBehind
                    if (render.pills.isEmpty()) return@drawBehind
                    val layoutText = layout.layoutInput.text.text
                    val textLen = layoutText.length
                    val sideGapHalfPx = MarkdownRenderer.PILL_SIDE_GAP.toPx() / 2f
                    if (textLen == 0) return@drawBehind

                    val defaultCornerRadius = CornerRadius(6.dp.toPx(), 6.dp.toPx())
                    val tagCornerRadius = CornerRadius(5.5.dp.toPx(), 5.5.dp.toPx())
                    val defaultHPad = 4.5.dp.toPx()
                    val tagHPad = 3.75.dp.toPx()
                    val minPillGapPx = 2.5.dp.toPx()
                    val defaultVPad = 2.dp.toPx()
                    val defaultBorderWidth = 1.dp.toPx()
                    val tagBorderWidth = 0.9.dp.toPx()

                    for (pillIdx in render.pills.indices) {
                        val pill = render.pills[pillIdx]
                        val start = pill.transformedRange.first
                        val end = pill.transformedRange.last + 1
                        if (start >= end || start >= textLen) continue

                        val clampedEnd = end.coerceAtMost(textLen)
                        val lineStart = layout.getLineForOffset(start)
                        val lineEnd = layout.getLineForOffset((clampedEnd - 1).coerceAtMost(textLen - 1))
                        val isTagPill = pill.kind == MarkdownPillKind.TAG
                        val desiredHPad = if (isTagPill) tagHPad else defaultHPad

                        for (line in lineStart..lineEnd) {
                            val left = if (line == lineStart) {
                                // Android places the pill's offset in the middle of the widened space's letter
                                // spacing (widenSpacesBesidePills): move past the half that falls inside.
                                val atStart = layout.getHorizontalPosition(start, true)
                                val widened = pill.kind != MarkdownPillKind.LINK && start > 0 && layoutText[start - 1] == ' '
                                if (widened) atStart + sideGapHalfPx else atStart
                            } else {
                                layout.getLineLeft(line)
                            }
                            val right = if (line == lineEnd) {
                                layout.getHorizontalPosition(clampedEnd, true)
                            } else {
                                layout.getLineRight(line)
                            }
                            val textLeft = minOf(left, right)
                            val textRight = maxOf(left, right)

                            var leftPad = desiredHPad
                            var rightPad = desiredHPad

                            // Prevent overlapping the preceding pill on the same line
                            if (line == lineStart && pillIdx > 0) {
                                val prevPill = render.pills[pillIdx - 1]
                                val prevEnd = (prevPill.transformedRange.last + 1).coerceIn(0, textLen)
                                if (prevEnd <= start && prevEnd > 0) {
                                    val prevEndLine = layout.getLineForOffset(prevEnd - 1)
                                    if (prevEndLine == line) {
                                        val prevRight = layout.getHorizontalPosition(prevEnd, true)
                                        val gap = textLeft - prevRight
                                        if (gap >= 0f && gap < desiredHPad * 2f + minPillGapPx) {
                                            leftPad = ((gap - minPillGapPx) * 0.5f).coerceAtLeast(1.dp.toPx())
                                        }
                                    }
                                }
                            }

                            // Prevent overlapping the following pill on the same line
                            if (line == lineEnd && pillIdx < render.pills.lastIndex) {
                                val nextPill = render.pills[pillIdx + 1]
                                val nextStart = nextPill.transformedRange.first.coerceIn(0, textLen)
                                if (nextStart >= clampedEnd && nextStart < textLen) {
                                    val nextStartLine = layout.getLineForOffset(nextStart)
                                    if (nextStartLine == line) {
                                        val nextLeft = layout.getHorizontalPosition(nextStart, true)
                                        val gap = nextLeft - textRight
                                        if (gap >= 0f && gap < desiredHPad * 2f + minPillGapPx) {
                                            rightPad = ((gap - minPillGapPx) * 0.5f).coerceAtLeast(1.dp.toPx())
                                        }
                                    }
                                }
                            }

                            val lineTop = layout.getLineTop(line)
                            val lineBottom = layout.getLineBottom(line)
                            val lineHeight = lineBottom - lineTop
                            val verticalInset = if (isTagPill) {
                                (lineHeight * 0.115f).coerceIn(1.75.dp.toPx(), 3.5.dp.toPx())
                            } else {
                                defaultVPad
                            }

                            val rectLeft = textLeft - leftPad
                            val rectRight = textRight + rightPad
                            val rectTop = lineTop + verticalInset
                            val rectBottom = lineBottom - verticalInset

                            val rectWidth = rectRight - rectLeft
                            val rectHeight = rectBottom - rectTop
                            if (rectWidth <= 0f || rectHeight <= 0f) continue

                            val activeRadius = if (isTagPill) tagCornerRadius else defaultCornerRadius
                            val activeStroke = if (isTagPill) tagBorderWidth else defaultBorderWidth

                            if (isTagPill) {
                                // Subtle dark backing so the formal tag tint remains pure inside colored blocks or callouts
                                drawRoundRect(
                                    color = AppColors.Surface.copy(alpha = 0.72f),
                                    topLeft = Offset(rectLeft, rectTop),
                                    size = Size(rectWidth, rectHeight),
                                    cornerRadius = activeRadius,
                                )
                            }

                            drawRoundRect(
                                color = pill.backgroundColor,
                                topLeft = Offset(rectLeft, rectTop),
                                size = Size(rectWidth, rectHeight),
                                cornerRadius = activeRadius,
                            )
                            pill.borderColor?.let { borderColor ->
                                drawRoundRect(
                                    color = borderColor,
                                    topLeft = Offset(rectLeft, rectTop),
                                    size = Size(rectWidth, rectHeight),
                                    cornerRadius = activeRadius,
                                    style = Stroke(width = activeStroke),
                                )
                            }
                        }
                    }
                }
                .pointerInput(Unit) {
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                        val pills = currentRender.pills
                        if (pills.isEmpty()) return@awaitEachGesture
                        val layout = textLayoutResult ?: return@awaitEachGesture
                        val padPx = 8.dp.toPx()
                        val hitPill = findHitPill(layout, pills, down.position, padPx)
                            ?: return@awaitEachGesture
                        if (down.isConsumed) return@awaitEachGesture
                        down.consume()
                        pillTouched[0] = true

                        var isTap = true
                        var finished = false
                        while (!finished) {
                            val event = awaitPointerEvent(PointerEventPass.Initial)
                            val change = event.changes.firstOrNull { it.id == down.id }
                                ?: event.changes.firstOrNull()
                            if (change == null) {
                                isTap = false
                                finished = true
                            } else if (!change.pressed) {
                                finished = true
                                isTap = isTap &&
                                    (change.uptimeMillis - down.uptimeMillis) <
                                    viewConfiguration.longPressTimeoutMillis &&
                                    findHitPill(layout, currentRender.pills, change.position, padPx * 1.5f) == hitPill
                                if (isTap) {
                                    change.consume()
                                }
                            } else if ((change.position - down.position).getDistance() >
                                viewConfiguration.touchSlop
                            ) {
                                isTap = false
                            }
                        }
                        if (!isTap) return@awaitEachGesture

                        val tapHandler = currentOnTapInlinePill
                        if (tapHandler != null) {
                            tapHandler.invoke(hitPill)
                        } else {
                            when (hitPill.kind) {
                                MarkdownPillKind.TAG -> {
                                    val navTag = currentOnNavigateToTag
                                    if (navTag != null) {
                                        navTag.invoke(hitPill.target)
                                    } else {
                                        val tagObj = currentAllObjects.find { obj ->
                                            obj.plainTitle.equals(hitPill.target, ignoreCase = true) ||
                                                obj.plainTitle.replace(" ", "_").equals(hitPill.target, ignoreCase = true)
                                        }
                                        if (tagObj != null) {
                                            currentOnNavigateToObject?.invoke(tagObj.id)
                                        }
                                    }
                                }
                                MarkdownPillKind.MENTION, MarkdownPillKind.WIKILINK -> {
                                    val targetObj = resolveInlinePillObject(hitPill.target, currentAllObjects, currentAllTypes)
                                    if (targetObj != null) {
                                        currentOnNavigateToObject?.invoke(targetObj.id)
                                    }
                                }
                                MarkdownPillKind.DATE -> {
                                    val isoDate = hitPill.target.removePrefix("@").trim().take(10)
                                    val parsed = runCatching { java.time.LocalDate.parse(isoDate) }.getOrNull()
                                    if (parsed != null && currentOnNavigateToDate != null) {
                                        currentOnNavigateToDate?.invoke(parsed)
                                    } else {
                                        currentOnNavigateToObject?.invoke("daily-$isoDate")
                                    }
                                }
                                MarkdownPillKind.LINK -> Unit
                            }
                        }
                    }
                }
                .onPreviewKeyEvent { event ->
                    val isBackspaceKeyDown = (event.type == KeyEventType.KeyDown) && (event.key == Key.Backspace)
                    val isCaretAtStart = textFieldValue.selection.collapsed && (textFieldValue.selection.start == 0)
                    if (isBackspaceKeyDown && isCaretAtStart && (onBackspaceOnEmpty != null)) {
                        onBackspaceOnEmpty()
                        return@onPreviewKeyEvent true
                    }
                    val isEnter = (event.type == KeyEventType.KeyDown) && (event.key == Key.Enter)
                    if (isEnter && !event.isShiftPressed && !isMultiline &&
                        (onEnter != null || onEnterAtOffset != null)
                    ) {
                        val caret = textFieldValue.selection.start
                            .coerceIn(0, textFieldValue.text.length)
                        if (onEnterAtOffset != null) {
                            onEnterAtOffset.invoke(caret)
                        } else {
                            onEnter?.invoke(
                                textFieldValue.text.substring(0, caret),
                                textFieldValue.text.substring(caret),
                            )
                        }
                        return@onPreviewKeyEvent true
                    }
                    val isShiftEnter = (event.type == KeyEventType.KeyDown) &&
                        (event.key == Key.Enter) && event.isShiftPressed
                    if (isShiftEnter) {
                        val spans = localSpans
                        val visible = spans.toVisibleString()
                        val caret = textFieldValue.selection.start.coerceIn(0, visible.length)
                        val (before, after) = RichSpanEngine.splitAt(spans, caret)
                        val merged = RichSpanEngine.coalesce(before + listOf(InlineSpan.Text("\n")) + after)
                        val newText = merged.toVisibleString()
                        localSpans = merged
                        lastEmittedText = newText
                        textFieldValue = TextFieldValue(newText, TextRange(caret + 1))
                        onSpansChange?.invoke(merged, caret + 1)
                        return@onPreviewKeyEvent true
                    }
                    false
                },
            visualTransformation = visualTransformation,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                autoCorrectEnabled = true,
                // Enter means "next block" in this editor. Using ImeAction.Next lets the IME keep
                // the keyboard open while focus moves, instead of inserting a newline that we
                // immediately roll back (which restarted the input session and made the keyboard
                // blink closed/open). Code/Math keep the default multiline behavior.
                imeAction = if (!isMultiline && (onEnter != null || onEnterAtOffset != null)) {
                    ImeAction.Next
                } else {
                    ImeAction.Default
                },
            ),
            keyboardActions = KeyboardActions(
                onNext = {
                    if (!isMultiline && (onEnter != null || onEnterAtOffset != null)) {
                        val caret = textFieldValue.selection.start
                            .coerceIn(0, textFieldValue.text.length)
                        if (onEnterAtOffset != null) {
                            onEnterAtOffset.invoke(caret)
                        } else {
                            onEnter?.invoke(
                                textFieldValue.text.substring(0, caret),
                                textFieldValue.text.substring(caret),
                            )
                        }
                    }
                },
            ),
            decorationBox = { innerTextField ->
                if (textFieldValue.text.isEmpty()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(
                                interactionSource = remember { MutableInteractionSource() },
                                indication = null,
                            ) {
                                runCatching { focusRequester.requestFocus() }
                                onFocusGained()
                            },
                    ) {
                        Text(
                            text = placeholder,
                            style = textStyle.copy(
                                color = AppColors.TextTertiary,
                                lineHeight = if (textStyle.lineHeight.isSpecified && textStyle.lineHeight.value > 0) {
                                    textStyle.lineHeight
                                } else {
                                    (textStyle.fontSize.value * 1.45f).sp
                                },
                                platformStyle = PlatformTextStyle(includeFontPadding = false),
                                lineHeightStyle = LineHeightStyle(
                                    alignment = LineHeightStyle.Alignment.Center,
                                    trim = LineHeightStyle.Trim.None,
                                ),
                            ),
                        )
                    }
                }
                innerTextField()
            },
        )
        }
    }
}

/**
 * Wraps the platform InputConnection to detect a Backspace that produces no text change because
 * the caret is already at offset 0. Compose only calls `onValueChange` when the text/selection
 * actually changes, so an empty block would otherwise never receive the delete.
 */
private class BackspaceTextInputInterceptor(
    private val shouldHandleBackspace: () -> Boolean,
    private val onBackspace: () -> Unit,
) : PlatformTextInputInterceptor {
    override suspend fun interceptStartInputMethod(
        request: PlatformTextInputMethodRequest,
        nextHandler: PlatformTextInputSession,
    ): Nothing {
        nextHandler.startInputMethod(
            PlatformTextInputMethodRequest { outAttributes: EditorInfo ->
                BackspaceAwareInputConnection(
                    delegate = request.createInputConnection(outAttributes),
                    shouldHandleBackspace = shouldHandleBackspace,
                    onBackspace = onBackspace,
                )
            },
        )
    }
}

private class BackspaceAwareInputConnection(
    delegate: InputConnection,
    private val shouldHandleBackspace: () -> Boolean,
    private val onBackspace: () -> Unit,
) : InputConnectionWrapper(delegate, false) {
    override fun deleteSurroundingText(beforeLength: Int, afterLength: Int): Boolean {
        if (beforeLength > 0 && shouldHandleBackspace()) {
            onBackspace()
            return true
        }
        return super.deleteSurroundingText(beforeLength, afterLength)
    }

    override fun deleteSurroundingTextInCodePoints(beforeLength: Int, afterLength: Int): Boolean {
        if (beforeLength > 0 && shouldHandleBackspace()) {
            onBackspace()
            return true
        }
        return super.deleteSurroundingTextInCodePoints(beforeLength, afterLength)
    }

    override fun sendKeyEvent(event: AndroidKeyEvent): Boolean {
        if (event.action == AndroidKeyEvent.ACTION_DOWN &&
            event.keyCode == AndroidKeyEvent.KEYCODE_DEL &&
            shouldHandleBackspace()
        ) {
            onBackspace()
            return true
        }
        return super.sendKeyEvent(event)
    }
}

private fun findHitPill(
    layout: TextLayoutResult,
    pills: List<MarkdownPill>,
    position: Offset,
    paddingPx: Float,
): MarkdownPill? {
    if (pills.isEmpty()) return null
    val textLen = layout.layoutInput.text.length
    if (textLen == 0) return null

    for (pill in pills) {
        val start = pill.transformedRange.first
        val end = pill.transformedRange.last + 1
        if (start >= end || start >= textLen) continue

        val lineStart = layout.getLineForOffset(start)
        val lineEnd = layout.getLineForOffset((end - 1).coerceAtMost(textLen - 1))

        for (line in lineStart..lineEnd) {
            val left = if (line == lineStart) {
                layout.getHorizontalPosition(start, true)
            } else {
                layout.getLineLeft(line)
            }
            val right = if (line == lineEnd) {
                layout.getHorizontalPosition(end, true)
            } else {
                layout.getLineRight(line)
            }
            val lineTop = layout.getLineTop(line)
            val lineBottom = layout.getLineBottom(line)

            val rectLeft = minOf(left, right) - paddingPx
            val rectRight = maxOf(left, right) + paddingPx
            val rectTop = lineTop - paddingPx * 0.5f
            val rectBottom = lineBottom + paddingPx * 0.5f

            if (position.x in rectLeft..rectRight && position.y in rectTop..rectBottom) {
                return pill
            }
        }
    }
    return null
}
