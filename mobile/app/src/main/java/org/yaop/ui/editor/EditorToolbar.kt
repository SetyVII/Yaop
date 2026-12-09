package org.yaop.ui.editor

import org.yaop.ui.tutorial.TourAnchor
import org.yaop.ui.tutorial.tourAnchor
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.ui.theme.AppColors

@Composable
internal fun rememberImeVisible(): Boolean {
    val density = LocalDensity.current
    return WindowInsets.ime.getBottom(density) > 0
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun rememberImeTargetVisible(): Boolean {
    val density = LocalDensity.current
    return WindowInsets.imeAnimationTarget.getBottom(density) > 0
}

/**
 * Host-side rendering of the Dynamic Island single-row toolbar + Pattern C Keyboard-Replacement Panel.
 */
@Composable
fun EditorToolbarRail(
    controller: EditorToolbarController?,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current
    val imeInsets = WindowInsets.ime
    val imeTargetVisible = rememberImeTargetVisible()
    var overflowActions by remember { mutableStateOf<List<EditorToolbarAction>?>(null) }
    var submenuAction by remember { mutableStateOf<EditorToolbarAction?>(null) }

    // Observe the animated IME height without reading it during composition: otherwise the whole
    // toolbar recomposes on every frame of the keyboard open/close animation.
    LaunchedEffect(controller, density, imeInsets) {
        snapshotFlow { imeInsets.getBottom(density) }
            .collect { imeBottomPx ->
                if (imeBottomPx > 0 && controller != null) {
                    val h = with(density) { imeBottomPx.toDp() }
                    if (h >= 180.dp) {
                        controller.lastImeHeightDp = h
                    }
                }
            }
    }

    val isVisible = controller != null &&
        controller.visible &&
        (imeTargetVisible || controller.forceVisibleWithoutIme || controller.panelType != EditorKeyboardPanelType.NONE)

    AnimatedVisibility(
        visible = isVisible,
        enter = expandVertically(
            expandFrom = Alignment.Bottom,
            animationSpec = spring(
                dampingRatio = Spring.DampingRatioMediumBouncy,
                stiffness = Spring.StiffnessMedium,
            ),
        ) + fadeIn(tween(150)),
        exit = shrinkVertically(
            shrinkTowards = Alignment.Bottom,
            animationSpec = spring(
                dampingRatio = Spring.DampingRatioMediumBouncy,
                stiffness = Spring.StiffnessMedium,
            ),
        ) + fadeOut(tween(150)),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .then(
                    if (!imeTargetVisible) Modifier.navigationBarsPadding() else Modifier,
                ),
        ) {
            EditorToolbarSurface(
                controller = controller,
                onRequestOverflow = {
                    overflowActions = controller?.actions.orEmpty().filter { !it.primary }
                },
                onRequestSubmenu = { submenuAction = it },
            )

            // Pattern C: Panel in place of the keyboard
            val panelType = controller?.panelType ?: EditorKeyboardPanelType.NONE
            val panelComposable = controller?.panelContent
            AnimatedVisibility(
                visible = panelType != EditorKeyboardPanelType.NONE && panelComposable != null && !imeTargetVisible,
                enter = expandVertically(tween(160)) + fadeIn(tween(160)),
                exit = shrinkVertically(tween(140)) + fadeOut(tween(140)),
            ) {
                val panelHeight = (controller?.lastImeHeightDp ?: 280.dp).coerceIn(250.dp, 330.dp)
                Surface(
                    color = AppColors.Surface,
                    border = BorderStroke(1.dp, AppColors.KeyboardBarBorder),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(panelHeight),
                ) {
                    panelComposable?.invoke(panelHeight)
                }
            }
        }
    }

    overflowActions?.let { actions ->
        if (actions.isNotEmpty()) {
            EditorToolbarOverflowSheet(
                actions = actions,
                onDismiss = { overflowActions = null },
            )
        } else {
            overflowActions = null
        }
    }
    submenuAction?.let { action ->
        EditorToolbarSubmenuSheet(
            action = action,
            onDismiss = { submenuAction = null },
        )
    }
}

@Composable
private fun EditorToolbarSurface(
    controller: EditorToolbarController?,
    onRequestOverflow: () -> Unit,
    onRequestSubmenu: (EditorToolbarAction) -> Unit,
) {
    val strings = editorToolbarStrings()
    val currentMode = controller?.mode ?: EditorToolbarMode.NORMAL
    val customRow = controller?.dynamicRowContent

    // Translucent pill bar docked above the keyboard. Only the shape
    // and colours are styled; the dynamic modes, actions and transitions below are untouched.
    Surface(
        color = Color(0xF8F5F4F1),
        shape = RoundedCornerShape(25.dp),
        border = BorderStroke(1.dp, AppColors.KeyboardBarBorder),
        shadowElevation = 2.dp,
        modifier = Modifier
            .padding(horizontal = 10.dp, vertical = 6.dp)
            .fillMaxWidth()
            .height(50.dp)
            .tourAnchor(TourAnchor.EDITOR_TOOLBAR),
    ) {
        AnimatedContent(
            targetState = currentMode,
            transitionSpec = {
                (fadeIn(tween(150)) + slideInVertically(tween(150)) { it / 3 })
                    .togetherWith(fadeOut(tween(120)) + slideOutVertically(tween(120)) { -it / 3 })
                    .using(SizeTransform(clip = false))
            },
            label = "DynamicToolbarTransition",
        ) { modeState ->
            val rowComposable = if (modeState == currentMode) customRow else null
            if (rowComposable != null) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp)
                        .padding(horizontal = 6.dp),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    rowComposable()
                }
            } else {
                val primaryActions = remember(controller?.actions) {
                    controller?.actions.orEmpty().filter { it.primary }
                }
                val secondaryCount = remember(controller?.actions) {
                    controller?.actions.orEmpty().count { !it.primary }
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp)
                        .padding(horizontal = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        primaryActions.forEach { action ->
                            val effective = if (action.id == "list" && action.isActive) {
                                action.copy(onClick = { onRequestSubmenu(action) })
                            } else {
                                action
                            }
                            EditorToolbarButton(action = effective, onRequestSubmenu = onRequestSubmenu)
                        }
                    }

                    if (secondaryCount > 0) {
                        EditorToolbarButton(
                            action = EditorToolbarAction(
                                id = "overflow",
                                title = strings.overflowTitle,
                                icon = Icons.Filled.MoreVert,
                                onClick = onRequestOverflow,
                            ),
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun EditorToolbarButton(
    action: EditorToolbarAction,
    onRequestSubmenu: ((EditorToolbarAction) -> Unit)? = null,
) {
    val tint = if (action.isActive) AppColors.Accent else (action.tint ?: AppColors.TextPrimary)
    val bgColor = if (action.isActive) AppColors.Accent.copy(alpha = 0.14f) else Color.Transparent
    val interaction: Modifier = if (action.submenu != null && onRequestSubmenu != null) {
        Modifier.combinedClickable(
            onClick = action.onClick,
            onLongClick = { onRequestSubmenu(action) },
        )
    } else {
        Modifier.clickable(onClick = action.onClick)
    }
    val hasLongGlyph = (action.glyph?.length ?: 0) > 2
    Box(
        modifier = Modifier
            .height(38.dp)
            .then(if (hasLongGlyph) Modifier.padding(horizontal = 4.dp) else Modifier.width(38.dp))
            .clip(RoundedCornerShape(10.dp))
            .background(bgColor, RoundedCornerShape(10.dp))
            .then(interaction)
            .padding(horizontal = if (hasLongGlyph) 8.dp else 0.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (action.icon != null) {
            Icon(
                imageVector = action.icon,
                contentDescription = action.title,
                tint = tint,
                modifier = Modifier.size(20.dp),
            )
        } else if (action.glyph != null) {
            Text(
                text = action.glyph,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = tint,
                maxLines = 1,
            )
        }
    }
}

/**
 * Reusable compact chip for Dynamic Island toolbar modes (@mention results, #tag results, block types, etc.).
 */
/** [color] darkened toward the ink just enough for 4.5:1 on [background] (WCAG AA, normal text). */
internal fun readableInk(color: Color, background: Color): Color {
    val bgLum = background.luminance()
    var t = 0f
    while (t < 1f) {
        val c = lerp(color, AppColors.TextPrimary, t)
        val (hi, lo) = c.luminance().let { if (it > bgLum) it to bgLum else bgLum to it }
        if ((hi + 0.05f) / (lo + 0.05f) >= 4.5f) return c
        t += 0.05f
    }
    return AppColors.TextPrimary
}

@Composable
internal fun ToolbarChip(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    leadingEmoji: String? = null,
    leadingIcon: ImageVector? = null,
    isAccent: Boolean = false,
    isActive: Boolean = false,
    chipColor: Color? = null,
) {
    val bg = when {
        chipColor != null -> chipColor.copy(alpha = 0.22f)
        isActive -> AppColors.Accent.copy(alpha = 0.20f)
        isAccent -> AppColors.Accent.copy(alpha = 0.14f)
        else -> AppColors.Surface
    }
    val border = when {
        chipColor != null -> chipColor.copy(alpha = 0.65f)
        isActive || isAccent -> AppColors.Accent.copy(alpha = 0.55f)
        else -> AppColors.BorderSubtle
    }
    val fg = when {
        chipColor != null -> readableInk(chipColor, bg.compositeOver(AppColors.Surface))
        isActive || isAccent -> AppColors.Accent
        else -> AppColors.TextPrimary
    }

    Row(
        modifier = modifier
            .height(34.dp)
            .clip(RoundedCornerShape(9.dp))
            .background(bg, RoundedCornerShape(9.dp))
            .border(BorderStroke(1.dp, border), RoundedCornerShape(9.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        if (!leadingEmoji.isNullOrBlank()) {
            Text(text = leadingEmoji, fontSize = 13.sp)
        } else if (leadingIcon != null) {
            Icon(
                imageVector = leadingIcon,
                contentDescription = null,
                tint = fg,
                modifier = Modifier.size(15.dp),
            )
        }
        Text(
            text = label,
            fontSize = 13.sp,
            fontWeight = FontWeight.Medium,
            color = fg,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            // A long object title must not fill the bar and hide the other results.
            modifier = Modifier.widthIn(max = 220.dp),
        )
    }
}
