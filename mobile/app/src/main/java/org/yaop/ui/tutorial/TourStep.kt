package org.yaop.ui.tutorial

/** Stable ids of the objects the welcome tour seeds (docs/tutorial.md §4). */
object TourIds {
    const val WELCOME = "tut.welcome"
    const val CANVAS = "tut.canvas"
    const val WEB = "tut.web"
    const val WELCOME_FIRST_BLOCK = "tut.welcome.p1"
}

/** Where a step needs the app to be when it starts. */
enum class TourPlace { HOME, SEARCH, OBJECT_WEB, OBJECT_WELCOME, OBJECT_CANVAS }

/** UI elements a step can spotlight. Screens tag them with `Modifier.tourAnchor`. */
enum class TourAnchor {
    HOME_JOURNAL, HOME_TASKS, HOME_CONTINUE, HOME_PINNED, HOME_CUSTOMIZE,
    WEB_CARD, EDITOR_BODY, EDITOR_TOOLBAR, SEARCH_FIELD, WHITEBOARD_OPTIONS,
}

/** Things the user does that complete a "try it" step. */
enum class TourSignal { BLOCKS_PANEL, SLASH, MENTION, TAG, SEARCH, SETTINGS, PINNED }

/**
 * The guided tour, in order. A step with a [signal] waits for the user to do it (or for
 * "I did it"); the others advance with "Next". [counted] steps show in the progress dots.
 */
enum class TourStep(
    val place: TourPlace,
    val anchor: TourAnchor? = null,
    val signal: TourSignal? = null,
    val counted: Boolean = true,
) {
    WELCOME(TourPlace.HOME, counted = false),
    JOURNAL(TourPlace.HOME, TourAnchor.HOME_JOURNAL),
    TASKS(TourPlace.HOME, TourAnchor.HOME_TASKS),
    OBJECTS(TourPlace.HOME, TourAnchor.HOME_CONTINUE),
    WEB(TourPlace.OBJECT_WEB, TourAnchor.WEB_CARD),
    EDITOR(TourPlace.OBJECT_WELCOME, TourAnchor.EDITOR_BODY),
    TOOLBAR(TourPlace.OBJECT_WELCOME, TourAnchor.EDITOR_TOOLBAR),
    PLUS(TourPlace.OBJECT_WELCOME, TourAnchor.EDITOR_TOOLBAR, TourSignal.BLOCKS_PANEL),
    SLASH(TourPlace.OBJECT_WELCOME, TourAnchor.EDITOR_TOOLBAR, TourSignal.SLASH),
    MENTION(TourPlace.OBJECT_WELCOME, TourAnchor.EDITOR_TOOLBAR, TourSignal.MENTION),
    TAG(TourPlace.OBJECT_WELCOME, TourAnchor.EDITOR_TOOLBAR, TourSignal.TAG),
    SEARCH(TourPlace.SEARCH, TourAnchor.SEARCH_FIELD, TourSignal.SEARCH),
    SETTINGS(TourPlace.HOME, TourAnchor.HOME_CUSTOMIZE, TourSignal.SETTINGS),
    PINNED(TourPlace.HOME, TourAnchor.HOME_PINNED),
    PIN(TourPlace.OBJECT_CANVAS, TourAnchor.WHITEBOARD_OPTIONS, TourSignal.PINNED),
    PINNED_DONE(TourPlace.HOME, TourAnchor.HOME_PINNED),
    FINISH(TourPlace.HOME, counted = false),
    ;

    val next: TourStep? get() = entries.getOrNull(ordinal + 1)

    /** 1-based position among the counted steps, or 0 for the welcome and finish cards. */
    val number: Int get() = if (!counted) 0 else entries.take(ordinal + 1).count { it.counted }

    companion object {
        val total: Int = entries.count { it.counted }

        /** The step a signal completes, given the current one; null if it does not apply. */
        fun completedBy(current: TourStep?, signal: TourSignal): TourStep? =
            current?.takeIf { it.signal == signal }

        /** Restores a saved step name; unknown or missing names restart nothing. */
        fun parse(name: String?): TourStep? = entries.firstOrNull { it.name == name }
    }
}
