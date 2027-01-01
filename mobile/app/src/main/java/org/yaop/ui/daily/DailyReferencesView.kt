package org.yaop.ui.daily

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Event
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Search
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import org.yaop.ui.common.SubtleSwipeActionBox
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectType
import org.yaop.ui.common.TypeBadge
import org.yaop.ui.theme.AppColors
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
internal fun DailyReferenceColumn(
    title: String,
    icon: ImageVector,
    objects: List<PkmObject>,
    allTypes: List<ObjectType>,
    selectedDateIso: String? = null,
    maxItems: Int = Int.MAX_VALUE,
    onSeeAll: (() -> Unit)? = null,
    onNavigateToObject: (String) -> Unit,
    onToggleTask: (PkmObject) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(AppColors.Surface, RoundedCornerShape(10.dp))
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Icon(icon, contentDescription = null, tint = AppColors.Accent, modifier = Modifier.size(14.dp))
            Text(
                text = "$title (${objects.size})",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextSecondary,
            )
        }

        Spacer(modifier = Modifier.height(2.dp))

        objects.take(maxItems).forEach { obj ->
            val objType = allTypes.find { type -> type.id == obj.typeId }
            val isTask = obj.typeId == DefaultTypes.TASK.id
            val isDone = obj.isTaskDone

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(6.dp))
                    .background(AppColors.SurfaceElevated, RoundedCornerShape(6.dp))
                    .clickable { onNavigateToObject(obj.id) }
                    .padding(horizontal = 6.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (isTask) {
                    Checkbox(
                        checked = isDone,
                        onCheckedChange = { onToggleTask(obj) },
                        colors = CheckboxDefaults.colors(
                            checkedColor = AppColors.Accent,
                            uncheckedColor = AppColors.BorderHover,
                            checkmarkColor = AppColors.Background,
                        ),
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                } else if (!obj.icon?.emoji.isNullOrBlank()) {
                    Text(text = obj.icon.emoji, fontSize = 12.sp)
                    Spacer(modifier = Modifier.width(4.dp))
                }

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = obj.plainTitle.ifBlank { stringResource(R.string.untitled_object) },
                        fontSize = 12.sp,
                        color = if (isDone) AppColors.TextTertiary else AppColors.TextPrimary,
                        textDecoration = if (isDone) TextDecoration.LineThrough else TextDecoration.None,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val snippet = remember(obj, selectedDateIso) { getObjectPreviewSnippet(obj, selectedDateIso) }
                    if (snippet.isNotBlank() && snippet != obj.plainTitle) {
                        Text(
                            text = snippet,
                            fontSize = 10.sp,
                            color = AppColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }

                if (objType != null && !isTask) {
                    Spacer(modifier = Modifier.width(4.dp))
                    TypeBadge(type = objType, modifier = Modifier.padding(0.dp))
                }
            }
        }

        if (objects.size > maxItems && onSeeAll != null) {
            Text(
                text = stringResource(R.string.home_see_all),
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.Accent,
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .clickable(onClick = onSeeAll)
                    .padding(horizontal = 4.dp, vertical = 2.dp),
            )
        }
    }
}

private enum class ReferencesFilter {
    ALL,
    TASKS,
    MENTIONS,
    DATES,
}

@Composable
fun DailyReferencesView(
    selectedDate: LocalDate,
    currentLocale: Locale,
    relatedTasks: List<PkmObject>,
    relatedDates: List<PkmObject>,
    relatedObjectsAndTags: List<PkmObject>,
    allTypes: List<ObjectType>,
    onNavigateToObject: (String) -> Unit,
    onToggleTask: (PkmObject) -> Unit,
    modifier: Modifier = Modifier,
) {
    var activeFilter by remember { mutableStateOf(ReferencesFilter.ALL) }
    var inlineQuery by remember(selectedDate) { mutableStateOf("") }
    val untitledLabel = stringResource(R.string.untitled_object)

    val needle = inlineQuery.trim()
    val tasksList = remember(relatedTasks, needle) {
        if (needle.isEmpty()) relatedTasks else relatedTasks.filter { it.plainTitle.contains(needle, ignoreCase = true) }
    }
    val mentionsList = remember(relatedObjectsAndTags, needle) {
        if (needle.isEmpty()) relatedObjectsAndTags else relatedObjectsAndTags.filter { it.plainTitle.contains(needle, ignoreCase = true) }
    }
    val datesList = remember(relatedDates, needle) {
        if (needle.isEmpty()) relatedDates else relatedDates.filter { it.plainTitle.contains(needle, ignoreCase = true) }
    }
    val unfilteredTotal = remember(relatedTasks, relatedObjectsAndTags, relatedDates) {
        (relatedTasks + relatedObjectsAndTags + relatedDates).distinctBy { it.id }.size
    }
    val totalCount = remember(tasksList, mentionsList, datesList) {
        (tasksList + mentionsList + datesList).distinctBy { it.id }.size
    }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (unfilteredTotal > 6) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(AppColors.Surface, RoundedCornerShape(12.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    imageVector = Icons.Default.Search,
                    contentDescription = null,
                    tint = AppColors.TextTertiary,
                    modifier = Modifier.size(16.dp),
                )
                BasicTextField(
                    value = inlineQuery,
                    onValueChange = { inlineQuery = it },
                    singleLine = true,
                    textStyle = TextStyle(fontSize = 13.sp, color = AppColors.TextPrimary),
                    cursorBrush = SolidColor(AppColors.Accent),
                    modifier = Modifier.weight(1f),
                    decorationBox = { inner ->
                        if (inlineQuery.isEmpty()) {
                            Text(
                                text = stringResource(R.string.filter_inline_placeholder),
                                fontSize = 13.sp,
                                color = AppColors.TextTertiary,
                            )
                        }
                        inner()
                    },
                )
                if (inlineQuery.isNotEmpty()) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = stringResource(R.string.action_close),
                        tint = AppColors.TextTertiary,
                        modifier = Modifier
                            .size(16.dp)
                            .clickable { inlineQuery = "" },
                    )
                }
            }
        }
        // Filter pills
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TimelineFilterChip(
                title = stringResource(R.string.references_filter_all, totalCount),
                isSelected = activeFilter == ReferencesFilter.ALL,
                onClick = { activeFilter = ReferencesFilter.ALL },
            )
            TimelineFilterChip(
                title = stringResource(R.string.references_filter_tasks, tasksList.size),
                isSelected = activeFilter == ReferencesFilter.TASKS,
                onClick = { activeFilter = ReferencesFilter.TASKS },
            )
            TimelineFilterChip(
                title = stringResource(R.string.references_filter_mentions, mentionsList.size),
                isSelected = activeFilter == ReferencesFilter.MENTIONS,
                onClick = { activeFilter = ReferencesFilter.MENTIONS },
            )
            TimelineFilterChip(
                title = stringResource(R.string.references_filter_dates, datesList.size),
                isSelected = activeFilter == ReferencesFilter.DATES,
                onClick = { activeFilter = ReferencesFilter.DATES },
            )
        }

        if (totalCount == 0) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(AppColors.Surface, RoundedCornerShape(14.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(14.dp))
                    .padding(28.dp),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(AppColors.SurfaceElevated, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Default.Link,
                            contentDescription = null,
                            tint = AppColors.Accent,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                    Text(
                        text = stringResource(R.string.references_empty_title),
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = AppColors.TextPrimary,
                    )
                    Text(
                        text = stringResource(R.string.references_empty_desc),
                        fontSize = 12.sp,
                        color = AppColors.TextSecondary,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        } else {
            val formattedDateKey = remember(selectedDate) { selectedDate.format(DateTimeFormatter.ISO_LOCAL_DATE) }
            val showTasks = (activeFilter == ReferencesFilter.ALL || activeFilter == ReferencesFilter.TASKS) && tasksList.isNotEmpty()
            val showMentions = (activeFilter == ReferencesFilter.ALL || activeFilter == ReferencesFilter.MENTIONS) && mentionsList.isNotEmpty()
            val showDates = (activeFilter == ReferencesFilter.ALL || activeFilter == ReferencesFilter.DATES) && datesList.isNotEmpty()

            if (showTasks) {
                ReferencesGroupCard(
                    title = stringResource(R.string.references_section_tasks),
                    icon = Icons.Default.CheckCircle,
                    items = tasksList,
                    allTypes = allTypes,
                    untitledLabel = untitledLabel,
                    selectedDateIso = formattedDateKey,
                    onNavigateToObject = onNavigateToObject,
                    onToggleTask = onToggleTask,
                )
            }

            if (showMentions) {
                ReferencesGroupCard(
                    title = stringResource(R.string.references_section_mentions),
                    icon = Icons.Default.Link,
                    items = mentionsList,
                    allTypes = allTypes,
                    untitledLabel = untitledLabel,
                    selectedDateIso = formattedDateKey,
                    onNavigateToObject = onNavigateToObject,
                    onToggleTask = onToggleTask,
                )
            }

            if (showDates) {
                ReferencesGroupCard(
                    title = stringResource(R.string.references_section_dates),
                    icon = Icons.Default.Event,
                    items = datesList,
                    allTypes = allTypes,
                    untitledLabel = untitledLabel,
                    selectedDateIso = formattedDateKey,
                    onNavigateToObject = onNavigateToObject,
                    onToggleTask = onToggleTask,
                )
            }
        }
    }
}

@Composable
fun ReferencesGroupCard(
    title: String,
    icon: ImageVector,
    items: List<PkmObject>,
    allTypes: List<ObjectType>,
    untitledLabel: String,
    selectedDateIso: String? = null,
    onNavigateToObject: (String) -> Unit,
    onToggleTask: (PkmObject) -> Unit,
) {
    var showAll by remember(items) { mutableStateOf(false) }
    val visibleItems = if (showAll) items else items.take(20)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(AppColors.Surface, RoundedCornerShape(12.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = AppColors.Accent,
                modifier = Modifier.size(16.dp),
            )
            Text(
                text = "$title (${items.size})",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextSecondary,
            )
        }

        visibleItems.forEach { obj ->
            val objType = allTypes.find { it.id == obj.typeId }
            val isTask = obj.typeId == DefaultTypes.TASK.id
            val isDone = obj.isTaskDone
            val snippet = remember(obj, selectedDateIso) { getObjectPreviewSnippet(obj, selectedDateIso) }

            SubtleSwipeActionBox(
                modifier = Modifier.fillMaxWidth(),
                enabled = isTask,
                shape = RoundedCornerShape(8.dp),
                onSwipeRight = if (isTask) { { onToggleTask(obj) } } else null,
                swipeRightIcon = if (isDone) Icons.Default.RadioButtonUnchecked else Icons.Default.Check,
                swipeRightColor = if (isDone) AppColors.TextSecondary else AppColors.Accent,
                swipeRightBackground = if (isDone) AppColors.SurfaceElevated else AppColors.Accent.copy(alpha = 0.16f),
                swipeRightLabel = if (isDone) stringResource(R.string.action_swipe_uncomplete) else stringResource(R.string.action_swipe_complete),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(AppColors.SurfaceElevated, RoundedCornerShape(8.dp))
                        .clickable { onNavigateToObject(obj.id) }
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (isTask) {
                        Checkbox(
                            checked = isDone,
                            onCheckedChange = { onToggleTask(obj) },
                            colors = CheckboxDefaults.colors(
                                checkedColor = AppColors.Accent,
                                uncheckedColor = AppColors.BorderHover,
                                checkmarkColor = AppColors.Background,
                            ),
                            modifier = Modifier.size(18.dp),
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                    } else if (!obj.icon?.emoji.isNullOrBlank()) {
                        Text(text = obj.icon.emoji, fontSize = 14.sp)
                        Spacer(modifier = Modifier.width(6.dp))
                    }

                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = obj.plainTitle.ifBlank { untitledLabel },
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = if (isTask && isDone) AppColors.TextTertiary else AppColors.TextPrimary,
                            textDecoration = if (isTask && isDone) TextDecoration.LineThrough else TextDecoration.None,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (snippet.isNotBlank()) {
                            Spacer(modifier = Modifier.height(2.dp))
                            Text(
                                text = snippet,
                                fontSize = 11.sp,
                                color = AppColors.TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }

                    if (objType != null && !isTask) {
                        Spacer(modifier = Modifier.width(6.dp))
                        TypeBadge(type = objType)
                    }
                }
            }
        }

        if (!showAll && items.size > 20) {
            Text(
                text = stringResource(R.string.home_see_all),
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.Accent,
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .clickable { showAll = true }
                    .padding(horizontal = 4.dp, vertical = 2.dp),
            )
        }
    }
}
