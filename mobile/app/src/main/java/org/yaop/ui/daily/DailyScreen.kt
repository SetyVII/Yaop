package org.yaop.ui.daily

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Event
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.CoverSpec
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.ObjectIcon
import org.yaop.core.model.ObjectType
import org.yaop.core.model.PropertyKeys
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.TaskStatus
import org.yaop.core.model.toTextSpan
import org.yaop.core.model.toggleTaskStatus
import org.yaop.core.repository.PkmRepository
import org.yaop.ui.editor.BlockListEditor
import org.yaop.ui.editor.BlockOperations
import org.yaop.ui.editor.EditorKeyboardPanelType
import org.yaop.ui.editor.EditorToolbarRail
import org.yaop.ui.editor.LocalEditorToolbarController
import org.yaop.ui.editor.rememberEditorToolbarController
import org.yaop.ui.editor.EditorBottomSheet
import org.yaop.ui.theme.AppColors
import org.yaop.ui.theme.enterOnChange
import org.yaop.ui.theme.YaopTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.WeekFields
import java.util.Locale
import java.util.UUID

enum class JournalViewTab {
    JOURNAL,
    REFERENCES,
    CREATED,
}

private val INLINE_ISO_DATE_REGEX = Regex("""\b(\d{4}-\d{2}-\d{2})\b""")

@Volatile
private var cachedActivityDates: Set<LocalDate> = emptySet()

@Volatile
private var cachedActivitySignature: Int = 0

@Composable
fun DailyScreen(
    repository: PkmRepository,
    onNavigateToObject: (String) -> Unit,
    initialDate: LocalDate? = null,
    onBack: (() -> Unit)? = null,
    // Height of the app's dock when the journal is shown as a tab: the editing bar sits above it.
    dockPadding: Dp = 0.dp,
) {
    val coroutineScope = rememberCoroutineScope()
    val configuration = LocalConfiguration.current
    val currentLocale = remember(configuration) {
        configuration.locales[0] ?: Locale.getDefault()
    }
    var selectedDate by remember { mutableStateOf(initialDate ?: org.yaop.core.model.JournalDay.today()) }
    LaunchedEffect(initialDate) {
        if (initialDate != null) {
            selectedDate = initialDate
        }
    }
    val formattedDateKey = remember(selectedDate) { selectedDate.format(DateTimeFormatter.ISO_LOCAL_DATE) }

    val allDailyObjects by repository.getObjectsByType(DefaultTypes.DAILY.id)
        .collectAsState(initial = repository.getCachedObjectsByType(DefaultTypes.DAILY.id))
    val allActiveObjects by repository.getAllActiveObjects()
        .collectAsState(initial = repository.getCachedAllActiveObjects())
    val allTypes by repository.getAllTypes()
        .collectAsState(initial = repository.getCachedTypes().ifEmpty { DefaultTypes.ALL })

    val currentDailyObject = remember(selectedDate, allDailyObjects) {
        allDailyObjects.find { item ->
            val dateProp = item.journalDateIso
            (dateProp == formattedDateKey) || (item.id == "daily-$formattedDateKey")
        }
    }

    val datesWithActivity by produceState(
        initialValue = cachedActivityDates,
        key1 = allActiveObjects,
        key2 = allDailyObjects,
    ) {
        // Cheap revision-based signature: restarts when any object changes, but skips the full
        // block/span scan when only unrelated metadata changed.
        val sig = allActiveObjects.fold(17) { acc, obj -> 31 * acc + obj.revision.hashCode() } * 31 +
            allDailyObjects.fold(17) { acc, obj -> 31 * acc + obj.revision.hashCode() }
        if (sig == cachedActivitySignature && cachedActivityDates.isNotEmpty()) {
            value = cachedActivityDates
            return@produceState
        }
        value = withContext(Dispatchers.Default) {
            val dateSet = mutableSetOf<LocalDate>()
            val defaultZone = ZoneId.systemDefault()
            // 1. Daily notes with content
            for (daily in allDailyObjects) {
                if (daily.blocks.isNotEmpty() || daily.summary.isNotEmpty()) {
                    val iso = daily.journalDateIso ?: if (daily.id.startsWith("daily-")) daily.id.removePrefix("daily-") else null
                    iso?.let(::parseIsoLocalDateFast)?.let { dateSet.add(it) }
                }
            }
            // 2. Objects created on dates, with DateRange properties, or mentioning dates
            for (obj in allActiveObjects) {
                parseIsoLocalDateFast(obj.createdAt)?.let { dateSet.add(it) }
                    ?: parseCreatedInstant(obj)?.atZone(defaultZone)?.toLocalDate()?.let { dateSet.add(it) }

                for ((_, propValue) in obj.properties) {
                    if (propValue is PropertyValue.DateRange) {
                        parseIsoLocalDateFast(propValue.startDate)?.let { dateSet.add(it) }
                    }
                }

                for (block in obj.blocks) {
                    for (span in BlockOperations.extractSpans(block)) {
                        when (span) {
                            is InlineSpan.Date -> {
                                val clean = span.isoDate.removePrefix("@").trim()
                                parseIsoLocalDateFast(clean)?.let { dateSet.add(it) }
                            }
                            is InlineSpan.Mention -> {
                                if (span.targetObjectId.startsWith("daily-")) {
                                    val clean = span.targetObjectId.removePrefix("daily-")
                                    parseIsoLocalDateFast(clean)?.let { dateSet.add(it) }
                                }
                            }
                            is InlineSpan.Text -> {
                                if (span.text.indexOf('-') >= 0) {
                                    INLINE_ISO_DATE_REGEX.findAll(span.text).forEach { m ->
                                        parseIsoLocalDateFast(m.groupValues[1])?.let { dateSet.add(it) }
                                    }
                                }
                            }
                            else -> Unit
                        }
                    }
                }
            }
            cachedActivityDates = dateSet
            cachedActivitySignature = sig
            dateSet
        }
    }

    // Relationship scanning is O(objects × blocks). Run it off the main thread so switching dates
    // or receiving a database emission never blocks the UI / calendar pager.
    val dailyRelations by produceState(
        initialValue = DailyDateRelations(),
        selectedDate,
        formattedDateKey,
        allActiveObjects,
        currentDailyObject?.id,
    ) {
        value = withContext(Dispatchers.Default) {
            computeDailyRelations(
                allActiveObjects = allActiveObjects,
                selectedDate = selectedDate,
                formattedDateKey = formattedDateKey,
                currentDailyId = currentDailyObject?.id,
            )
        }
    }

    val relatedTasks = dailyRelations.relatedTasks
    val relatedDates = dailyRelations.relatedDates
    val relatedObjectsAndTags = dailyRelations.relatedObjectsAndTags
    val createdOnDateObjects = dailyRelations.createdOnDateObjects

    val onQuickCreate: (String, Boolean) -> Unit = { titleText, isTask ->
        coroutineScope.launch {
            val newId = UUID.randomUUID().toString()
            val targetInstant = if (selectedDate == org.yaop.core.model.JournalDay.today()) {
                Instant.now()
            } else {
                selectedDate.atTime(LocalTime.now()).atZone(ZoneId.systemDefault()).toInstant()
            }
            val timestampStr = targetInstant.toString()
            val typeId = if (isTask) DefaultTypes.TASK.id else DefaultTypes.NOTE.id
            val iconEmoji = if (isTask) "☑" else "📝"
            val props = if (isTask) {
                mapOf(
                    PropertyKeys.STATUS to PropertyValue.Select(TaskStatus.TODO.id),
                    PropertyKeys.DUE_DATE to PropertyValue.DateRange(formattedDateKey),
                )
            } else {
                emptyMap()
            }
            val newObj = PkmObject(
                id = newId,
                typeId = typeId,
                title = titleText.toTextSpan(),
                icon = ObjectIcon(emoji = iconEmoji),
                createdAt = timestampStr,
                updatedAt = timestampStr,
                properties = props,
            )
            repository.saveObject(newObj)
        }
    }

    val onCreateObject: (String) -> Unit = { typeId ->
        coroutineScope.launch {
            val newId = UUID.randomUUID().toString()
            val targetInstant = if (selectedDate == org.yaop.core.model.JournalDay.today()) {
                Instant.now()
            } else {
                selectedDate.atTime(LocalTime.now()).atZone(ZoneId.systemDefault()).toInstant()
            }
            val timestampStr = targetInstant.toString()
            val selectedType = allTypes.find { it.id == typeId }
            val isTask = typeId == DefaultTypes.TASK.id || typeId == "type_task"
            val props = if (isTask) {
                mapOf(
                    PropertyKeys.STATUS to PropertyValue.Select(TaskStatus.TODO.id),
                    PropertyKeys.DUE_DATE to PropertyValue.DateRange(formattedDateKey),
                )
            } else {
                emptyMap()
            }
            val newObj = PkmObject(
                id = newId,
                typeId = typeId,
                title = emptyList(),
                icon = selectedType?.icon ?: ObjectIcon(emoji = "📝"),
                createdAt = timestampStr,
                updatedAt = timestampStr,
                properties = props,
            )
            repository.saveObject(newObj)
            onNavigateToObject(newId)
        }
    }

    var pendingSaveJob by remember(formattedDateKey) { mutableStateOf<Job?>(null) }
    val latestUnsavedDailyRef = remember(formattedDateKey) { arrayOf<PkmObject?>(null) }

    fun flushDailySaveNow() {
        if (pendingSaveJob?.isActive == true) {
            pendingSaveJob?.cancel()
            pendingSaveJob = null
            latestUnsavedDailyRef[0]?.let { unsaved ->
                coroutineScope.launch {
                    repository.saveObject(unsaved)
                }
            }
        }
    }

    val currentDailyId = currentDailyObject?.id ?: "daily-$formattedDateKey"
    DisposableEffect(currentDailyId) {
        repository.activeEditingObjectId = currentDailyId
        onDispose {
            if (repository.activeEditingObjectId == currentDailyId) {
                repository.activeEditingObjectId = null
            }
        }
    }

    DisposableEffect(formattedDateKey) {
        onDispose {
            flushDailySaveNow()
        }
    }

    DailyContent(
        selectedDate = selectedDate,
        onDateChange = {
            flushDailySaveNow()
            selectedDate = it
        },
        currentDailyObject = currentDailyObject,
        onCreateDailyObject = {
            coroutineScope.launch {
                val humanDate = selectedDate.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(currentLocale))
                val newObj = PkmObject(
                    id = "daily-$formattedDateKey",
                    typeId = DefaultTypes.DAILY.id,
                    title = humanDate.toTextSpan(),
                    icon = ObjectIcon(emoji = "📅"),
                    properties = mapOf(
                        "date" to PropertyValue.DateRange(formattedDateKey),
                    ),
                )
                repository.saveObject(newObj)
            }
        },
        onUpdateBlocks = { newBlocks ->
            val base = latestUnsavedDailyRef[0]?.copy(
                properties = currentDailyObject?.properties ?: latestUnsavedDailyRef[0]!!.properties,
                icon = currentDailyObject?.icon ?: latestUnsavedDailyRef[0]!!.icon,
                cover = currentDailyObject?.cover ?: latestUnsavedDailyRef[0]!!.cover,
            ) ?: currentDailyObject
            if (base != null) {
                val updated = base.copy(blocks = newBlocks)
                latestUnsavedDailyRef[0] = updated
                pendingSaveJob?.cancel()
                pendingSaveJob = coroutineScope.launch {
                    delay(1500L)
                    repository.saveObject(updated)
                }
            }
        },
        createdOnDateObjects = createdOnDateObjects,
        relatedTasks = relatedTasks,
        relatedDates = relatedDates,
        relatedObjectsAndTags = relatedObjectsAndTags,
        allTypes = allTypes,
        datesWithActivity = datesWithActivity,
        onNavigateToObject = onNavigateToObject,
        onToggleTask = { taskObj ->
            coroutineScope.launch {
                repository.saveObject(taskObj.toggleTaskStatus())
            }
        },
        onQuickCreate = onQuickCreate,
        onCreateObject = onCreateObject,
        onBack = onBack,
        repository = repository,
        dockPadding = dockPadding,
    )
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
fun DailyContent(
    selectedDate: LocalDate,
    onDateChange: (LocalDate) -> Unit,
    currentDailyObject: PkmObject?,
    onCreateDailyObject: () -> Unit,
    onUpdateBlocks: (List<Block>) -> Unit,
    createdOnDateObjects: List<PkmObject> = emptyList(),
    relatedTasks: List<PkmObject>,
    relatedDates: List<PkmObject>,
    relatedObjectsAndTags: List<PkmObject>,
    allTypes: List<ObjectType>,
    datesWithActivity: Set<LocalDate> = emptySet(),
    onNavigateToObject: (String) -> Unit,
    onToggleTask: (PkmObject) -> Unit,
    onQuickCreate: (String, Boolean) -> Unit = { _, _ -> },
    onCreateObject: (String) -> Unit = {},
    onBack: (() -> Unit)? = null,
    repository: PkmRepository? = null,
    dockPadding: Dp = 0.dp,
) {
    var activeTab by remember { mutableStateOf(JournalViewTab.JOURNAL) }
    var isCalendarExpanded by remember { mutableStateOf(value = false) }
    var showEditorBottomSheet by remember { mutableStateOf(value = false) }
    var focusFirstBlockRequests by remember(selectedDate) { mutableIntStateOf(0) }
    val coroutineScope = rememberCoroutineScope()

    // Contextual editing toolbar hosted here (same as ObjectDetailScreen):
    // the editor publishes visibility/actions, this rail renders them pinned
    // above the software keyboard.
    val toolbarController = rememberEditorToolbarController()

    val configuration = LocalConfiguration.current
    val currentLocale = remember(configuration) {
        configuration.locales[0] ?: Locale.getDefault()
    }
    val formattedDateKey = remember(selectedDate) { selectedDate.format(DateTimeFormatter.ISO_LOCAL_DATE) }

    val weekNumber = remember(selectedDate, currentLocale) {
        selectedDate[WeekFields.of(currentLocale).weekOfYear()]
    }

    val density = LocalDensity.current
    val imeVisible = WindowInsets.ime.getBottom(density) > 0
    val imeTargetVisible = WindowInsets.imeAnimationTarget.getBottom(density) > 0
    val focusManager = LocalFocusManager.current
    val keyboardController = LocalSoftwareKeyboardController.current
    LaunchedEffect(imeVisible) {
        if (imeVisible && isCalendarExpanded) {
            isCalendarExpanded = false
        }
    }

    // The contextual toolbar is drawn as a bottom overlay. Reserve its height in the scroll
    // viewport; otherwise the last line being typed sits underneath the toolbar and looks
    // "covered by the keyboard" even though imePadding() already moved the content up.
    val isToolbarVisible = activeTab == JournalViewTab.JOURNAL &&
        toolbarController.visible &&
        (imeVisible || toolbarController.forceVisibleWithoutIme ||
            toolbarController.panelType != EditorKeyboardPanelType.NONE)
    val toolbarHeight = when {
        !isToolbarVisible -> 0.dp
        toolbarController.panelType != EditorKeyboardPanelType.NONE ->
            48.dp + toolbarController.lastImeHeightDp
        toolbarController.dynamicRowContent != null -> 92.dp
        else -> 52.dp
    }

    val scrollState = rememberScrollState()

    val totalReferencesCount = remember(relatedTasks, relatedObjectsAndTags, relatedDates) {
        (relatedTasks + relatedObjectsAndTags + relatedDates).distinctBy { it.id }.size
    }

    CompositionLocalProvider(
        LocalEditorToolbarController provides toolbarController,
    ) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(org.yaop.ui.theme.AppBackgroundBrush.Background),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .imePadding()
                .padding(bottom = toolbarHeight),
        ) {
            // Top Bar: Back, 3-Pill Switcher, More Options (...)
            // Pinned at the top outside verticalScroll so it dynamically adapts to
            // any device's status bar via statusBarsPadding() and NEVER scrolls away.
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Box(
                    modifier = Modifier
                        .size(42.dp)
                        .clip(CircleShape)
                        .background(AppColors.Surface, CircleShape)
                        .clickable { onBack?.invoke() },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = stringResource(R.string.back),
                        tint = AppColors.TextPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                }

                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(24.dp))
                        .background(AppColors.Surface, RoundedCornerShape(24.dp))
                        .padding(3.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    JournalPillTab(
                        title = stringResource(R.string.tab_journal),
                        icon = Icons.Default.CalendarMonth,
                        isSelected = activeTab == JournalViewTab.JOURNAL,
                        onClick = { activeTab = JournalViewTab.JOURNAL },
                    )
                    JournalPillTab(
                        title = stringResource(R.string.tab_references),
                        icon = Icons.Default.Link,
                        isSelected = activeTab == JournalViewTab.REFERENCES,
                        badgeCount = totalReferencesCount,
                        onClick = { activeTab = JournalViewTab.REFERENCES },
                    )
                    JournalPillTab(
                        title = stringResource(R.string.tab_created),
                        icon = Icons.Default.GridView,
                        isSelected = activeTab == JournalViewTab.CREATED,
                        badgeCount = createdOnDateObjects.size,
                        onClick = { activeTab = JournalViewTab.CREATED },
                    )
                }

                // While writing, "Done" replaces the options button (as in an object): it is the
                // visible way to close the keyboard and the editing bar.
                val isEditing = activeTab == JournalViewTab.JOURNAL &&
                    (imeTargetVisible || toolbarController.visible)
                if (isEditing) {
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(CircleShape)
                            .background(AppColors.Accent, CircleShape)
                            .clickable {
                                focusManager.clearFocus(force = true)
                                keyboardController?.hide()
                                toolbarController.endEditing()
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Default.Check,
                            contentDescription = stringResource(R.string.action_done),
                            tint = Color.White,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                } else {
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(CircleShape)
                            .background(AppColors.Surface, CircleShape)
                            .clickable { if (currentDailyObject != null) showEditorBottomSheet = true },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Default.MoreHoriz,
                            contentDescription = stringResource(R.string.options),
                            tint = AppColors.TextPrimary,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }
            }

            // Scrollable Content Area: Starts below the Top Bar
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(scrollState)
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 80.dp),
            ) {
                Spacer(modifier = Modifier.height(10.dp))

                // Unified Fluid Calendar (Collapses to week strip, expands to full month without duplication)
        UnifiedJournalCalendar(
            selectedDate = selectedDate,
            onDateChange = onDateChange,
            isExpanded = isCalendarExpanded,
            onToggleExpanded = { isCalendarExpanded = !isCalendarExpanded },
            currentLocale = currentLocale,
            datesWithActivity = datesWithActivity,
        )

        // Changing day: the day below the calendar slides in from the side of the new date.
        Column(modifier = Modifier.fillMaxWidth().enterOnChange(selectedDate)) {

        Spacer(modifier = Modifier.height(18.dp))

        // Subheader: Day of the week + "Today" badge (+ image privacy eye on the right)
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            val dayOfWeekText = remember(selectedDate, currentLocale) {
                selectedDate.format(DateTimeFormatter.ofPattern("EEEE", currentLocale))
                    .replaceFirstChar { if (it.isLowerCase()) it.titlecase(currentLocale) else it.toString() }
            }
            Text(
                text = dayOfWeekText,
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.Accent,
            )

            if (selectedDate == org.yaop.core.model.JournalDay.today()) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(AppColors.AccentSubtle, RoundedCornerShape(12.dp))
                        .padding(horizontal = 9.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = stringResource(R.string.today),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.Accent,
                    )
                }
            }
            Spacer(Modifier.weight(1f))
            org.yaop.ui.common.ImagePrivacyButton()
        }

        Spacer(modifier = Modifier.height(6.dp))

        val formattedDateLong = remember(selectedDate, currentLocale) {
            selectedDate.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(currentLocale))
        }
        Text(
            text = formattedDateLong,
            fontSize = 30.sp,
            fontWeight = FontWeight.Bold,
            color = AppColors.TextPrimary,
            lineHeight = 36.sp,
            letterSpacing = (-0.5).sp,
        )

        Spacer(modifier = Modifier.height(4.dp))

        Text(
            text = stringResource(R.string.week_number, weekNumber),
            fontSize = 13.sp,
            color = AppColors.TextTertiary,
        )

        Spacer(modifier = Modifier.height(16.dp))

        when (activeTab) {
            JournalViewTab.JOURNAL -> {
                // Compact row of today's tasks & events right above the daily note editor
                val todayTasksAndEvents = remember(relatedTasks, relatedDates) {
                    relatedTasks + relatedDates
                }
                if (todayTasksAndEvents.isNotEmpty()) {
                    val untitledLabel = stringResource(R.string.untitled_object)
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 14.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            text = stringResource(R.string.daily_tasks_and_events_header, todayTasksAndEvents.size),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextSecondary,
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            todayTasksAndEvents.forEach { item ->
                                val isTask = item.typeId == DefaultTypes.TASK.id
                                val isDone = item.isTaskDone
                                Row(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(AppColors.Surface, RoundedCornerShape(10.dp))
                                        .clickable {
                                            if (isTask) {
                                                onToggleTask(item)
                                            } else {
                                                onNavigateToObject(item.id)
                                            }
                                        }
                                        .padding(horizontal = 10.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        text = if (isTask) {
                                            if (isDone) "☑" else "☐"
                                        } else {
                                            item.icon?.emoji ?: "📅"
                                        },
                                        fontSize = 13.sp,
                                        color = if (isTask && isDone) AppColors.Accent else AppColors.TextPrimary,
                                    )
                                    Text(
                                        text = item.plainTitle.ifBlank { untitledLabel },
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Medium,
                                        color = if (isTask && isDone) AppColors.TextTertiary else AppColors.TextPrimary,
                                        textDecoration = if (isTask && isDone) TextDecoration.LineThrough else TextDecoration.None,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }
                }

                if (currentDailyObject == null) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(AppColors.Surface, RoundedCornerShape(12.dp))
                            .clickable {
                                focusFirstBlockRequests++
                                onCreateDailyObject()
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                Icons.Default.Add,
                                contentDescription = null,
                                tint = AppColors.TextPrimary,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = stringResource(R.string.daily_note),
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AppColors.TextPrimary,
                            )
                        }
                    }
                } else {
                    if (repository != null) org.yaop.ui.habits.DailyHabitsSection(selectedDate, repository)
                    BlockListEditor(
                        blocks = currentDailyObject.blocks,
                        onBlocksChange = onUpdateBlocks,
                        repository = repository,
                        onNavigateToObject = onNavigateToObject,
                        onNavigateToDate = onDateChange,
                        ownerObjectId = currentDailyObject.id,
                        focusFirstBlockRequests = focusFirstBlockRequests,
                    )
                }

                // References Section
                val objectsAndTagsLabel = stringResource(R.string.objects_and_tags)
                val relatedDatesLabel = stringResource(R.string.related_dates)
                val relatedTasksLabel = stringResource(R.string.related_tasks)

                val activeColumns = listOfNotNull(
                    if (relatedObjectsAndTags.isNotEmpty()) Triple(objectsAndTagsLabel, Icons.Default.Link, relatedObjectsAndTags) else null,
                    if (relatedDates.isNotEmpty()) Triple(relatedDatesLabel, Icons.Default.Event, relatedDates) else null,
                    if (relatedTasks.isNotEmpty()) Triple(relatedTasksLabel, Icons.Default.CheckCircle, relatedTasks) else null,
                )

                if (activeColumns.isNotEmpty()) {
                    Spacer(modifier = Modifier.height(30.dp))
                    Text(
                        text = stringResource(R.string.references_for_this_day),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextSecondary,
                    )
                    Spacer(modifier = Modifier.height(10.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        activeColumns.forEach { (title, icon, list) ->
                            Box(modifier = Modifier.weight(1f)) {
                                DailyReferenceColumn(
                                    title = title,
                                    icon = icon,
                                    objects = list,
                                    allTypes = allTypes,
                                    selectedDateIso = formattedDateKey,
                                    maxItems = 4,
                                    onSeeAll = { activeTab = JournalViewTab.REFERENCES },
                                    onNavigateToObject = onNavigateToObject,
                                    onToggleTask = onToggleTask,
                                )
                            }
                        }
                    }
                }
            }
            JournalViewTab.REFERENCES -> {
                DailyReferencesView(
                    selectedDate = selectedDate,
                    currentLocale = currentLocale,
                    relatedTasks = relatedTasks,
                    relatedDates = relatedDates,
                    relatedObjectsAndTags = relatedObjectsAndTags,
                    allTypes = allTypes,
                    onNavigateToObject = onNavigateToObject,
                    onToggleTask = onToggleTask,
                )
            }
            JournalViewTab.CREATED -> {
                DailyCreatedGalleryView(
                    selectedDate = selectedDate,
                    currentLocale = currentLocale,
                    createdObjects = createdOnDateObjects,
                    allTypes = allTypes,
                    onNavigateToObject = onNavigateToObject,
                    onToggleTask = onToggleTask,
                    onCreateObject = onCreateObject,
                    referencesCount = totalReferencesCount,
                    onSwitchToReferences = { activeTab = JournalViewTab.REFERENCES },
                )
            }
        }

        Spacer(modifier = Modifier.height(80.dp))
        }
    }
    }

    if (showEditorBottomSheet && currentDailyObject != null) {
        val dailyNoteText = stringResource(R.string.daily_note)
        EditorBottomSheet(
            onDismissRequest = { showEditorBottomSheet = false },
            showDescription = currentDailyObject.summary.isNotEmpty(),
            onToggleDescription = {
                coroutineScope.launch {
                    val newSummary = if (currentDailyObject.summary.isEmpty()) dailyNoteText.toTextSpan() else emptyList()
                    repository?.saveObject(currentDailyObject.copy(summary = newSummary))
                }
            },
            currentEmoji = currentDailyObject.icon?.emoji,
            onSelectEmoji = { emoji ->
                coroutineScope.launch {
                    repository?.saveObject(currentDailyObject.copy(icon = ObjectIcon(emoji = emoji)))
                }
            },
            hasCover = currentDailyObject.cover != null,
            onToggleCover = {
                coroutineScope.launch {
                    val newCover = if (currentDailyObject.cover == null) CoverSpec(assetId = "cover_daily") else null
                    repository?.saveObject(currentDailyObject.copy(cover = newCover))
                }
            },
            propertiesCount = currentDailyObject.properties.size,
            onOpenProperties = {
                onNavigateToObject(currentDailyObject.id)
            },
            onUndo = {},
            onRedo = {},
            isPinned = currentDailyObject.isPinned,
            onTogglePin = {
                coroutineScope.launch {
                    repository?.saveObject(currentDailyObject.copy(isPinned = !currentDailyObject.isPinned))
                }
            },
            onMoveToTrash = {
                coroutineScope.launch {
                    repository?.moveToTrash(currentDailyObject.id)
                }
            },
        )
    }

    // Contextual editing toolbar pinned above the keyboard.
    if (activeTab == JournalViewTab.JOURNAL) {
        EditorToolbarRail(
            controller = toolbarController,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = if (imeTargetVisible) 0.dp else dockPadding),
        )
    }
    }
    }
}

@Preview(showBackground = true, backgroundColor = 0xFF151518)
@Composable
fun DailyScreenPreview() {
    YaopTheme {
        DailyContent(
            selectedDate = org.yaop.core.model.JournalDay.today(),
            onDateChange = {},
            currentDailyObject = null,
            onCreateDailyObject = {},
            onUpdateBlocks = {},
            createdOnDateObjects = emptyList(),
            relatedTasks = listOf(
                PkmObject(
                    typeId = DefaultTypes.TASK.id,
                    title = "Submit project proposal".toTextSpan(),
                    properties = mapOf(PropertyKeys.STATUS to PropertyValue.Select(TaskStatus.TODO.id)),
                ),
            ),
            relatedDates = emptyList(),
            relatedObjectsAndTags = emptyList(),
            allTypes = DefaultTypes.ALL,
            onNavigateToObject = {},
            onToggleTask = {},
        )
    }
}
