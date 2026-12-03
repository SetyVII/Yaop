package org.yaop.core.model

import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Vault settings and the journal day (spec/object.md §Vault settings): the hidden synced object
 * `yaop-vault-settings` carries `day_starts_at` (0–6); the journal date of an instant is the local
 * date of `local time − day_starts_at hours`.
 */
object JournalDay {
    const val VAULT_SETTINGS_ID = "yaop-vault-settings"

    /** Last value read from the settings object (the repository keeps it current). */
    @Volatile
    var dayStartsAt: Int = 0

    /** A number truncated and clamped to 0–6; anything else 0. */
    fun dayStartsAtOf(value: Any?): Int = when (value) {
        is Number -> {
            val d = value.toDouble()
            if (d.isNaN() || d.isInfinite()) 0 else d.toLong().coerceIn(0, 6).toInt()
        }
        else -> 0
    }

    fun dateOf(local: LocalDateTime, startHour: Int = dayStartsAt): LocalDate =
        local.minusHours(startHour.toLong()).toLocalDate()

    /** "Today" for the journal, daily notes, habits and quick capture. */
    fun today(): LocalDate = dateOf(LocalDateTime.now())
}
