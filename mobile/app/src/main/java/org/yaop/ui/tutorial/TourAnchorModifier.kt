package org.yaop.ui.tutorial

import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned

/**
 * Marks this element as [anchor] for the welcome tour. It only measures while the current step
 * looks for it, so it costs nothing the rest of the time.
 */
fun Modifier.tourAnchor(anchor: TourAnchor): Modifier = composed {
    if (TourState.step?.anchor != anchor) return@composed Modifier
    DisposableEffect(anchor) { onDispose { TourState.anchors.remove(anchor) } }
    Modifier.onGloballyPositioned { TourState.anchors[anchor] = it.boundsInRoot() }
}
