package org.yaop.ui.tutorial

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TourStepTest {

    @Test fun stepsRunInOrderAndEndAfterFinish() {
        assertEquals(TourStep.JOURNAL, TourStep.WELCOME.next)
        assertEquals(TourStep.FINISH, TourStep.PINNED_DONE.next)
        assertNull(TourStep.FINISH.next)
    }

    @Test fun welcomeAndFinishAreNotCounted() {
        assertEquals(0, TourStep.WELCOME.number)
        assertEquals(0, TourStep.FINISH.number)
        assertEquals(1, TourStep.JOURNAL.number)
        assertEquals(TourStep.total, TourStep.PINNED_DONE.number)
        assertEquals(TourStep.entries.size - 2, TourStep.total)
    }

    @Test fun signalOnlyCompletesTheStepWaitingForIt() {
        assertEquals(TourStep.SLASH, TourStep.completedBy(TourStep.SLASH, TourSignal.SLASH))
        assertNull(TourStep.completedBy(TourStep.MENTION, TourSignal.SLASH))
        assertNull(TourStep.completedBy(TourStep.TOOLBAR, TourSignal.BLOCKS_PANEL))
        assertNull(TourStep.completedBy(null, TourSignal.PINNED))
    }

    @Test fun parseRestoresSavedNames() {
        assertEquals(TourStep.PIN, TourStep.parse("PIN"))
        assertNull(TourStep.parse("GONE"))
        assertNull(TourStep.parse(null))
    }
}
