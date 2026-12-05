package org.yaop.ui.tutorial

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Rect

/**
 * The welcome tour's device-local state: the current step (null = not running) and whether the
 * tour objects still have to be seeded. Never synced: the tour objects are the shared part.
 */
object TourState {
    private const val PREFS = "yaop_tour"
    private const val KEY_STEP = "step"
    private const val KEY_SEED = "seed_pending"
    private var prefs: SharedPreferences? = null

    var step by mutableStateOf<TourStep?>(null); private set
    var seedPending by mutableStateOf(false); private set

    /** Last known bounds (root coordinates) of the anchors the current step looks for. */
    val anchors = mutableStateMapOf<TourAnchor, Rect>()

    fun init(context: Context) {
        if (prefs != null) return
        val p = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        prefs = p
        step = TourStep.parse(p.getString(KEY_STEP, null))
        seedPending = p.getBoolean(KEY_SEED, false)
    }

    /** Seed the tour objects (idempotent) and start at the welcome card: after creating a vault, or from settings. */
    fun requestStart() {
        seedPending = true
        prefs?.edit()?.putBoolean(KEY_SEED, true)?.apply()
    }

    fun seeded() {
        seedPending = false
        prefs?.edit()?.putBoolean(KEY_SEED, false)?.apply()
        go(TourStep.WELCOME)
    }

    fun advance() = go(step?.next)

    fun skip() = go(TourStep.FINISH)

    fun finish() = go(null)

    /** A "try it" step the user just did: [TourHost] advances after a beat, so they see the result. */
    var completed by mutableStateOf<TourStep?>(null); private set

    fun onSignal(signal: TourSignal) {
        TourStep.completedBy(step, signal)?.let { completed = it }
    }

    private fun go(target: TourStep?) {
        // Anchors are not cleared: one the next step reuses keeps its bounds, the others
        // remove themselves when their modifier turns off (tourAnchor).
        step = target
        completed = null
        prefs?.edit()?.putString(KEY_STEP, target?.name)?.apply()
    }
}
