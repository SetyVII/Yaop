package org.yaop.ui.tutorial

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import org.yaop.core.repository.PkmRepository

private const val SIGNAL_BEAT_MS = 1200L

/**
 * Runs the welcome tour on top of the app: seeds its objects when asked, takes the app to each
 * step's place, listens for the pin and draws the overlay. [goTo] performs the navigation.
 */
@Composable
fun TourHost(repository: PkmRepository, goTo: (TourPlace) -> Unit) {
    val context = LocalContext.current
    if (TourState.seedPending) {
        LaunchedEffect(Unit) {
            TourSeed.seed(context, repository)
            TourState.seeded()
        }
        return
    }
    val step = TourState.step ?: return

    val completed = TourState.completed
    if (completed != null) {
        LaunchedEffect(completed) {
            delay(SIGNAL_BEAT_MS)
            if (TourState.step == completed) TourState.advance()
        }
    }
    LaunchedEffect(step) {
        if (step.place != TourPlace.ANYWHERE) goTo(step.place)
    }
    if (step == TourStep.PIN) {
        LaunchedEffect(Unit) {
            repository.observeObject(TourIds.CANVAS).filter { it?.isPinned == true }.first()
            TourState.onSignal(TourSignal.PINNED)
        }
    }
    TourOverlay(step, step.anchor?.let { TourState.anchors[it] })
}
