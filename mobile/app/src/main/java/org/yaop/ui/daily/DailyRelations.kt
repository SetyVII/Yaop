package org.yaop.ui.daily

import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.HybridLogicalClock
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.toPlainText
import org.yaop.ui.editor.BlockOperations
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

internal data class DailyDateRelations(
    val relatedTasks: List<PkmObject> = emptyList(),
    val relatedDates: List<PkmObject> = emptyList(),
    val relatedObjectsAndTags: List<PkmObject> = emptyList(),
    val createdOnDateObjects: List<PkmObject> = emptyList(),
)

internal fun parseIsoLocalDateFast(raw: String): LocalDate? {
    if (raw.length < 10 || raw[4] != '-' || raw[7] != '-') return null
    val y = (raw[0] - '0') * 1000 + (raw[1] - '0') * 100 + (raw[2] - '0') * 10 + (raw[3] - '0')
    val m = (raw[5] - '0') * 10 + (raw[6] - '0')
    val d = (raw[8] - '0') * 10 + (raw[9] - '0')
    if (y !in 1970..2100 || m !in 1..12 || d !in 1..31) return null
    return try {
        LocalDate.of(y, m, d)
    } catch (_: Exception) {
        null
    }
}

fun parseCreatedInstant(obj: PkmObject): Instant? {
    val raw = obj.createdAt
    if (raw.isNotEmpty()) {
        try {
            return Instant.parse(raw)
        } catch (_: Exception) {
        }
        try {
            return java.time.OffsetDateTime.parse(raw).toInstant()
        } catch (_: Exception) {
        }
        try {
            return java.time.LocalDateTime.parse(raw).atZone(ZoneId.systemDefault()).toInstant()
        } catch (_: Exception) {
        }
    }
    return runCatching {
        val (wallMillis, _) = HybridLogicalClock.parse(obj.hlc)
        if (wallMillis > 0) Instant.ofEpochMilli(wallMillis) else null
    }.getOrNull()
}

fun isObjectCreatedOnDate(
    obj: PkmObject,
    date: LocalDate,
    zoneId: ZoneId = ZoneId.systemDefault(),
    dateIso: String = date.format(DateTimeFormatter.ISO_LOCAL_DATE),
): Boolean {
    if (obj.createdAt.startsWith(dateIso)) {
        val instant = parseCreatedInstant(obj)
        return if (instant != null) {
            instant.atZone(zoneId).toLocalDate() == date
        } else {
            true
        }
    }
    // Check adjacent UTC date in case local timezone shifted the calendar day vs UTC ISO prefix
    val fastDate = parseIsoLocalDateFast(obj.createdAt)
    if (fastDate != null && kotlin.math.abs(ChronoUnit.DAYS.between(fastDate, date)) > 1L) {
        return false
    }
    val instant = parseCreatedInstant(obj) ?: return false
    return instant.atZone(zoneId).toLocalDate() == date
}

/**
 * Scans every object once to build the daily note relationships (tasks, date properties,
 * mentions and objects created on [selectedDate]). Pure function so it can run on a background
 * dispatcher via `produceState`.
 */
internal fun computeDailyRelations(
    allActiveObjects: List<PkmObject>,
    selectedDate: LocalDate,
    formattedDateKey: String,
    currentDailyId: String?,
): DailyDateRelations {
    val tasks = mutableListOf<PkmObject>()
    val dates = mutableListOf<PkmObject>()
    val mentions = mutableListOf<PkmObject>()
    val created = mutableListOf<PkmObject>()
    val dailyTargetId = "daily-$formattedDateKey"
    val zoneId = ZoneId.systemDefault()

    for (obj in allActiveObjects) {
        val isDaily = obj.typeId == DefaultTypes.DAILY.id || obj.typeId == "type_daily"
        if (!isDaily && isObjectCreatedOnDate(obj, selectedDate, zoneId, formattedDateKey)) {
            created.add(obj)
        }
        val isCurrentDaily = obj.id == currentDailyId ||
            obj.id == dailyTargetId ||
            obj.journalDateIso == formattedDateKey
        if (isCurrentDaily) continue

        val isTask = obj.typeId == DefaultTypes.TASK.id
        val hasDateProp = obj.properties.any { (_, propValue) ->
            (propValue as? PropertyValue.DateRange)?.startDate == formattedDateKey
        }

        if (isTask) {
            val hasBlockDateMention = !hasDateProp && obj.blocks.any { block ->
                BlockOperations.extractSpans(block).any { span ->
                    (span is InlineSpan.Date && span.isoDate.removePrefix("@").trim().startsWith(formattedDateKey)) ||
                        (span is InlineSpan.Mention && (span.targetObjectId == dailyTargetId || span.targetObjectId == formattedDateKey))
                }
            }
            if (hasDateProp || hasBlockDateMention) {
                tasks.add(obj)
            }
        } else {
            if (hasDateProp) {
                dates.add(obj)
            }

            val hasTitleMention = obj.plainTitle.contains(formattedDateKey)
            val hasBlockMention = !hasTitleMention && obj.blocks.any { block ->
                BlockOperations.extractSpans(block).any { span ->
                    when (span) {
                        is InlineSpan.Date -> span.isoDate.removePrefix("@").trim().startsWith(formattedDateKey)
                        is InlineSpan.Mention -> span.targetObjectId == dailyTargetId ||
                            span.targetObjectId == formattedDateKey ||
                            span.fallbackText?.contains(formattedDateKey) == true
                        is InlineSpan.Text -> span.text.contains(formattedDateKey)
                        else -> false
                    }
                }
            }
            val hasPropMention = !hasTitleMention && !hasBlockMention && obj.properties.any { (_, propValue) ->
                when (propValue) {
                    is PropertyValue.ObjectRelation -> propValue.targetObjectIds.any {
                        it == dailyTargetId || it == formattedDateKey
                    }
                    is PropertyValue.RichText -> propValue.spans.any { span ->
                        (span is InlineSpan.Date && span.isoDate.removePrefix("@").trim().startsWith(formattedDateKey)) ||
                            (span is InlineSpan.Mention && (span.targetObjectId == dailyTargetId || span.targetObjectId == formattedDateKey))
                    }
                    else -> false
                }
            }
            if (hasTitleMention || hasBlockMention || hasPropMention) {
                mentions.add(obj)
            }
        }
    }

    return DailyDateRelations(
        relatedTasks = tasks,
        relatedDates = dates,
        relatedObjectsAndTags = mentions,
        createdOnDateObjects = created,
    )
}

fun getObjectLocalTime(obj: PkmObject, zoneId: ZoneId = ZoneId.systemDefault()): LocalTime? {
    val instant = parseCreatedInstant(obj) ?: return null
    return instant.atZone(zoneId).toLocalTime()
}

fun formatObjectTime(time: LocalTime, locale: Locale): String {
    val formatter = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale)
    return time.format(formatter)
}

fun getObjectPreviewSnippet(obj: PkmObject, mentionDateKey: String? = null): String {
    if (!mentionDateKey.isNullOrBlank()) {
        for (block in obj.blocks) {
            val spans = BlockOperations.extractSpans(block)
            val text = spans.toPlainText().trim()
            if (text.contains(mentionDateKey) || spans.any { (it is InlineSpan.Date && it.isoDate.contains(mentionDateKey)) || (it is InlineSpan.Mention && it.targetObjectId.contains(mentionDateKey)) }) {
                return text
            }
        }
    }
    if (obj.plainSummary.isNotBlank()) return obj.plainSummary
    for (block in obj.blocks) {
        val spans = BlockOperations.extractSpans(block)
        val text = spans.toPlainText().trim()
        if (text.isNotBlank()) return text
    }
    return ""
}
