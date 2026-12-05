package org.yaop.ui.tutorial

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.ui.theme.AppButtonStyle
import org.yaop.ui.theme.AppColors
import org.yaop.ui.theme.AppFonts
import org.yaop.ui.theme.LineIcons

private val Scrim = Color(0x9E0C0A09)
private val HolePad = 6.dp
private val Gap = 12.dp
private val Margin = 16.dp

/**
 * Coach-mark layer: dims the app, cuts a hole around the current step's anchor and places the
 * card in the larger free space. Touches go through the dim, so "try it" steps work for real.
 */
@Composable
fun TourOverlay(step: TourStep, anchor: Rect?, modifier: Modifier = Modifier) {
    val density = LocalDensity.current
    val hole = anchor?.let { with(density) { it.inflate(HolePad.toPx()) } }
    Box(modifier.fillMaxSize()) {
        Canvas(
            Modifier
                .fillMaxSize()
                .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen },
        ) {
            drawRect(Scrim)
            if (hole != null) {
                val r = CornerRadius(16.dp.toPx())
                drawRoundRect(Color.Black, hole.topLeft, hole.size, r, blendMode = BlendMode.Clear)
                drawRoundRect(Color.White, hole.topLeft, hole.size, r, style = Stroke(2.dp.toPx()))
            }
        }
        CardSlot(hole) { TourCard(step, toolbarHidden = step.anchor == TourAnchor.EDITOR_TOOLBAR && anchor == null) }
    }
}

/** Puts the card above or below [hole], whichever side has more room, or centred without one. */
@Composable
private fun CardSlot(hole: Rect?, content: @Composable () -> Unit) {
    Layout(content, Modifier.fillMaxSize()) { measurables, constraints ->
        val margin = Margin.roundToPx()
        val gap = Gap.roundToPx()
        val width = (constraints.maxWidth - 2 * margin).coerceAtMost(420.dp.roundToPx())
        val card = measurables.first().measure(
            Constraints(minWidth = width, maxWidth = width, maxHeight = constraints.maxHeight),
        )
        val h = constraints.maxHeight
        val x = (constraints.maxWidth - width) / 2
        val y = when {
            hole == null -> (h - card.height) / 2
            hole.top > h - hole.bottom ->
                (hole.top.toInt() - gap - card.height).coerceAtLeast(margin * 3)
            else -> (hole.bottom.toInt() + gap).coerceAtMost(h - card.height - margin * 2)
        }
        layout(constraints.maxWidth, h) { card.place(x, y) }
    }
}

@Composable
private fun TourCard(step: TourStep, toolbarHidden: Boolean) {
    val (title, body) = copyOf(step)
    Column(
        Modifier
            .shadow(18.dp, RoundedCornerShape(22.dp))
            .clip(RoundedCornerShape(22.dp))
            .background(AppColors.SurfaceElevated)
            .semantics { liveRegion = LiveRegionMode.Polite }
            .padding(start = 18.dp, end = 18.dp, top = 18.dp, bottom = 8.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (step.counted) ProgressDots(step.number)
        Text(
            stringResource(title),
            fontFamily = AppFonts.InterTight, fontWeight = FontWeight.Medium,
            fontSize = 20.sp, lineHeight = 25.sp, letterSpacing = (-0.3).sp,
            color = AppColors.TextPrimary,
        )
        Text(
            stringResource(body),
            fontFamily = AppFonts.InterTight, fontSize = 14.sp, lineHeight = 20.sp,
            color = AppColors.TextSecondary,
        )
        if (toolbarHidden) {
            Text(
                stringResource(R.string.tour_toolbar_hidden),
                fontFamily = AppFonts.InterTight, fontWeight = FontWeight.Medium, fontSize = 14.sp,
                color = AppColors.TextPrimary,
            )
        }
        if (step == TourStep.OBJECTS) {
            ObjectRow(LineIcons.Note, R.string.tour_objects_text)
            ObjectRow(LineIcons.Canvas, R.string.tour_objects_canvas)
            ObjectRow(LineIcons.Web, R.string.tour_objects_web)
        }
        Buttons(step)
    }
}

@Composable
private fun ProgressDots(number: Int) {
    val label = stringResource(R.string.tour_progress, number, TourStep.total)
    Row(
        Modifier.semantics(mergeDescendants = true) { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        repeat(TourStep.total) { i ->
            Box(
                Modifier
                    .size(if (i + 1 == number) 14.dp else 6.dp, 6.dp)
                    .clip(CircleShape)
                    .background(if (i < number) AppColors.TextPrimary else AppColors.BorderSubtle),
            )
        }
    }
}

@Composable
private fun ObjectRow(icon: ImageVector, text: Int) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(32.dp).clip(RoundedCornerShape(9.dp)).background(AppColors.Surface),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, null, Modifier.size(18.dp), tint = AppColors.TextPrimary) }
        Spacer(Modifier.size(12.dp))
        Text(stringResource(text), fontFamily = AppFonts.InterTight, fontSize = 14.sp, color = AppColors.TextPrimary)
    }
}

@Composable
private fun Buttons(step: TourStep) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        if (step != TourStep.FINISH) {
            TextAction(R.string.tour_skip, filled = false) { TourState.skip() }
        }
        Spacer(Modifier.weight(1f))
        when {
            step == TourStep.WELCOME -> TextAction(R.string.tour_start, filled = true) { TourState.advance() }
            step == TourStep.FINISH -> TextAction(R.string.tour_done, filled = true) { TourState.finish() }
            step.signal != null -> TextAction(R.string.tour_did_it, filled = false) { TourState.advance() }
            else -> TextAction(R.string.tour_next, filled = true) { TourState.advance() }
        }
    }
}

@Composable
private fun TextAction(label: Int, filled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier
            .padding(vertical = 6.dp)
            .heightIn(min = 44.dp)
            .widthIn(min = 44.dp)
            .clip(RoundedCornerShape(22.dp))
            .background(if (filled) AppColors.Accent else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = if (filled) 20.dp else 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            stringResource(label).uppercase(),
            style = AppButtonStyle,
            color = if (filled) AppColors.AccentInk else AppColors.TextSecondary,
        )
    }
}

private fun copyOf(step: TourStep): Pair<Int, Int> = when (step) {
    TourStep.WELCOME -> R.string.tour_welcome_title to R.string.tour_welcome_body
    TourStep.JOURNAL -> R.string.tour_journal_title to R.string.tour_journal_body
    TourStep.TASKS -> R.string.tour_tasks_title to R.string.tour_tasks_body
    TourStep.OBJECTS -> R.string.tour_objects_title to R.string.tour_objects_body
    TourStep.WEB -> R.string.tour_web_title to R.string.tour_web_body
    TourStep.EDITOR -> R.string.tour_editor_title to R.string.tour_editor_body
    TourStep.TOOLBAR -> R.string.tour_toolbar_title to R.string.tour_toolbar_body
    TourStep.PLUS -> R.string.tour_plus_title to R.string.tour_plus_body
    TourStep.SLASH -> R.string.tour_slash_title to R.string.tour_slash_body
    TourStep.MENTION -> R.string.tour_mention_title to R.string.tour_mention_body
    TourStep.TAG -> R.string.tour_tag_title to R.string.tour_tag_body
    TourStep.SEARCH -> R.string.tour_search_title to R.string.tour_search_body
    TourStep.SETTINGS -> R.string.tour_settings_title to R.string.tour_settings_body
    TourStep.PINNED -> R.string.tour_pinned_title to R.string.tour_pinned_body
    TourStep.PIN -> R.string.tour_pin_title to R.string.tour_pin_body
    TourStep.PINNED_DONE -> R.string.tour_pinned_done_title to R.string.tour_pinned_done_body
    TourStep.FINISH -> R.string.tour_finish_title to R.string.tour_finish_body
}
