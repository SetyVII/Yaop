package org.yaop.ui.daily

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.ui.theme.AppColors
import kotlinx.coroutines.launch
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle as JavaTextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

@Composable
internal fun JournalPillTab(
    title: String,
    icon: ImageVector,
    isSelected: Boolean,
    badgeCount: Int = 0,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .background(
                color = if (isSelected) AppColors.Selection else Color.Transparent,
                shape = RoundedCornerShape(20.dp),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = if (isSelected) AppColors.TextPrimary else AppColors.TextSecondary,
                modifier = Modifier.size(15.dp),
            )
            Spacer(modifier = Modifier.width(5.dp))
            Text(
                text = title,
                fontSize = 12.sp,
                fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                color = if (isSelected) AppColors.TextPrimary else AppColors.TextSecondary,
            )
            if (badgeCount > 0) {
                Spacer(modifier = Modifier.width(5.dp))
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(
                            if (isSelected) AppColors.Accent else AppColors.SurfaceElevated,
                            CircleShape,
                        )
                        .padding(horizontal = 5.dp, vertical = 1.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = badgeCount.toString(),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (isSelected) AppColors.Background else AppColors.Accent,
                    )
                }
            }
        }
    }
}

@Composable
internal fun UnifiedJournalCalendar(
    selectedDate: LocalDate,
    onDateChange: (LocalDate) -> Unit,
    isExpanded: Boolean,
    onToggleExpanded: () -> Unit,
    currentLocale: Locale,
    datesWithActivity: Set<LocalDate> = emptySet(),
) {
    val coroutineScope = rememberCoroutineScope()
    val today = remember { org.yaop.core.model.JournalDay.today() }

    // Week pager constants & state (2000-01-03 is a Monday)
    val baseWeekDate = remember { LocalDate.of(2000, 1, 3) }
    val totalWeeks = 10_000
    val initialWeekPage = remember {
        ChronoUnit.WEEKS.between(baseWeekDate, selectedDate.with(DayOfWeek.MONDAY)).toInt()
            .coerceIn(0, totalWeeks - 1)
    }
    val weekPagerState = rememberPagerState(
        initialPage = initialWeekPage,
        pageCount = { totalWeeks },
    )

    // Month pager constants & state
    val baseMonth = remember { YearMonth.of(2000, 1) }
    val totalMonths = 2_400
    val initialMonthPage = remember {
        ChronoUnit.MONTHS.between(baseMonth, YearMonth.from(selectedDate)).toInt()
            .coerceIn(0, totalMonths - 1)
    }
    val monthPagerState = rememberPagerState(
        initialPage = initialMonthPage,
        pageCount = { totalMonths },
    )

    // Synchronize week pager when selectedDate changes externally
    LaunchedEffect(selectedDate) {
        val targetWeekPage = ChronoUnit.WEEKS.between(baseWeekDate, selectedDate.with(DayOfWeek.MONDAY)).toInt()
        if (weekPagerState.currentPage != targetWeekPage && targetWeekPage in 0 until totalWeeks) {
            weekPagerState.animateScrollToPage(targetWeekPage)
        }
    }

    // Synchronize month pager when expanded or when selectedDate changes
    LaunchedEffect(isExpanded, selectedDate) {
        if (isExpanded) {
            val targetMonthPage = ChronoUnit.MONTHS.between(baseMonth, YearMonth.from(selectedDate)).toInt()
            if (monthPagerState.currentPage != targetMonthPage && targetMonthPage in 0 until totalMonths) {
                monthPagerState.scrollToPage(targetMonthPage)
            }
        }
    }

    // When the user swipes between weeks horizontally, update selectedDate on settled page
    LaunchedEffect(weekPagerState) {
        snapshotFlow { weekPagerState.settledPage }.collect { settledPage ->
            val pageWeekStart = baseWeekDate.plusWeeks(settledPage.toLong())
            val currentWeekStart = selectedDate.with(DayOfWeek.MONDAY)
            if (pageWeekStart != currentWeekStart) {
                val dayOfWeekOffset = (selectedDate.dayOfWeek.value - 1).toLong()
                val newDate = pageWeekStart.plusDays(dayOfWeekOffset)
                onDateChange(newDate)
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(AppColors.Surface, RoundedCornerShape(16.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        AnimatedContent(
            targetState = isExpanded,
            transitionSpec = {
                (fadeIn(animationSpec = tween(220)) + expandVertically(animationSpec = spring(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = Spring.StiffnessMediumLow)))
                    .togetherWith(fadeOut(animationSpec = tween(150)) + shrinkVertically(animationSpec = spring(dampingRatio = Spring.DampingRatioNoBouncy, stiffness = Spring.StiffnessMediumLow)))
            },
            label = "UnifiedJournalCalendarMorph",
        ) { expanded ->
            if (expanded) {
                // Expanded Month View with Horizontal Swipe between months
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    val currentDisplayedMonth = remember(monthPagerState.currentPage) {
                        baseMonth.plusMonths(monthPagerState.currentPage.toLong())
                    }

                    // Month Navigation Header: [<] Month Year [>] and Jump to Today
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(32.dp)
                                    .clip(CircleShape)
                                    .background(AppColors.SurfaceElevated, CircleShape)
                                    .clickable {
                                        coroutineScope.launch {
                                            if (monthPagerState.currentPage > 0) {
                                                monthPagerState.animateScrollToPage(monthPagerState.currentPage - 1)
                                            }
                                        }
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Default.ChevronLeft,
                                    contentDescription = stringResource(R.string.action_previous_month),
                                    tint = AppColors.TextPrimary,
                                    modifier = Modifier.size(18.dp),
                                )
                            }

                            val monthYearText = remember(currentDisplayedMonth, currentLocale) {
                                val monthName = currentDisplayedMonth.month.getDisplayName(JavaTextStyle.FULL, currentLocale)
                                    .replaceFirstChar { if (it.isLowerCase()) it.titlecase(currentLocale) else it.toString() }
                                "$monthName ${currentDisplayedMonth.year}"
                            }
                            Text(
                                text = monthYearText,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = AppColors.TextPrimary,
                                modifier = Modifier.padding(horizontal = 6.dp),
                            )

                            Box(
                                modifier = Modifier
                                    .size(32.dp)
                                    .clip(CircleShape)
                                    .background(AppColors.SurfaceElevated, CircleShape)
                                    .clickable {
                                        coroutineScope.launch {
                                            if (monthPagerState.currentPage < totalMonths - 1) {
                                                monthPagerState.animateScrollToPage(monthPagerState.currentPage + 1)
                                            }
                                        }
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Default.ChevronRight,
                                    contentDescription = stringResource(R.string.action_next_month),
                                    tint = AppColors.TextPrimary,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }

                        // Shortcut chip: "Hoy"
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(AppColors.AccentSubtle, RoundedCornerShape(12.dp))
                                .clickable {
                                    val todayMonthPage = ChronoUnit.MONTHS.between(baseMonth, YearMonth.from(today)).toInt()
                                    coroutineScope.launch {
                                        monthPagerState.scrollToPage(todayMonthPage)
                                    }
                                    onDateChange(today)
                                    onToggleExpanded()
                                }
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = stringResource(R.string.today),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AppColors.Accent,
                            )
                        }
                    }

                    // Weekday initials row (localized)
                    val firstDayOfWeek = DayOfWeek.MONDAY
                    val dayNames = remember(currentLocale) {
                        (0..6).map {
                            firstDayOfWeek.plus(it.toLong())
                                .getDisplayName(JavaTextStyle.SHORT, currentLocale)
                                .replaceFirstChar { ch -> if (ch.isLowerCase()) ch.titlecase(currentLocale) else ch.toString() }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        dayNames.forEach { name ->
                            Text(
                                text = name.take(2),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AppColors.TextTertiary,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.width(36.dp),
                            )
                        }
                    }

                    // Swipeable Month Grid Pager
                    HorizontalPager(
                        state = monthPagerState,
                        modifier = Modifier.fillMaxWidth(),
                    ) { page ->
                        val browsingMonth = remember(page) { baseMonth.plusMonths(page.toLong()) }
                        val daysInMonth = browsingMonth.lengthOfMonth()
                        val firstDayOffset = (browsingMonth.atDay(1).dayOfWeek.value - 1) // 0 for Monday
                        val totalCells = ((firstDayOffset + daysInMonth + 6) / 7) * 7

                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            for (row in 0 until totalCells / 7) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    for (col in 0 until 7) {
                                        val cellIdx = row * 7 + col
                                        val dayNum = cellIdx - firstDayOffset + 1
                                        if (dayNum in 1..daysInMonth) {
                                            val cellDate = browsingMonth.atDay(dayNum)
                                            val isSelected = cellDate == selectedDate
                                            val isToday = cellDate == today
                                            val hasActivity = datesWithActivity.contains(cellDate)

                                            Box(
                                                modifier = Modifier
                                                    .size(36.dp)
                                                    .then(
                                                        when {
                                                            isSelected -> Modifier
                                                                .clip(CircleShape)
                                                                .background(AppColors.Accent, CircleShape)
                                                            isToday -> Modifier
                                                                .clip(CircleShape)
                                                                .border(1.5.dp, AppColors.Accent, CircleShape)
                                                                .background(AppColors.AccentSubtle, CircleShape)
                                                            // A day with content is a soft disc, not a dot squeezed under the number.
                                                            hasActivity -> Modifier
                                                                .clip(CircleShape)
                                                                .background(AppColors.TextPrimary.copy(alpha = 0.08f), CircleShape)
                                                            else -> Modifier
                                                        },
                                                    )
                                                    .clickable {
                                                        onDateChange(cellDate)
                                                        onToggleExpanded()
                                                    },
                                                contentAlignment = Alignment.Center,
                                            ) {
                                                Text(
                                                    text = dayNum.toString(),
                                                    fontSize = 13.sp,
                                                    fontWeight = if (isSelected || isToday) FontWeight.Bold else FontWeight.Normal,
                                                    color = when {
                                                        isSelected -> AppColors.Background
                                                        isToday -> AppColors.Accent
                                                        else -> AppColors.TextPrimary
                                                    },
                                                )
                                            }
                                        } else {
                                            Spacer(modifier = Modifier.size(36.dp))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                val shortWeekdayFormatter = remember(currentLocale) {
                    DateTimeFormatter.ofPattern("EEE", currentLocale)
                }
                // Collapsed Week View with Horizontal Swipe between weeks
                HorizontalPager(
                    state = weekPagerState,
                    modifier = Modifier.fillMaxWidth(),
                ) { page ->
                    val pageWeekStart = remember(page) { baseWeekDate.plusWeeks(page.toLong()) }
                    val weekDays = remember(pageWeekStart) { (0..6).map { pageWeekStart.plusDays(it.toLong()) } }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        weekDays.forEach { date ->
                            val isSelected = date == selectedDate
                            val isToday = date == today
                            val hasActivity = datesWithActivity.contains(date)

                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable { onDateChange(date) }
                                    .padding(vertical = 4.dp, horizontal = 2.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(36.dp)
                                        .then(
                                            when {
                                                isSelected -> Modifier
                                                    .clip(CircleShape)
                                                    .background(AppColors.Accent, CircleShape)
                                                isToday -> Modifier
                                                    .clip(CircleShape)
                                                    .border(1.5.dp, AppColors.Accent, CircleShape)
                                                    .background(AppColors.AccentSubtle, CircleShape)
                                                // A day with content is a soft disc, not a dot squeezed under the number.
                                                hasActivity -> Modifier
                                                    .clip(CircleShape)
                                                    .background(AppColors.TextPrimary.copy(alpha = 0.08f), CircleShape)
                                                else -> Modifier
                                            },
                                        ),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        text = date.dayOfMonth.toString(),
                                        fontSize = 14.sp,
                                        fontWeight = if (isSelected || isToday) FontWeight.Bold else FontWeight.Medium,
                                        color = when {
                                            isSelected -> AppColors.Background
                                            isToday -> AppColors.Accent
                                            else -> AppColors.TextPrimary
                                        },
                                    )
                                }

                                Spacer(modifier = Modifier.height(4.dp))

                                val dayLabel = remember(date, shortWeekdayFormatter, currentLocale) {
                                    date.format(shortWeekdayFormatter).lowercase(currentLocale)
                                }
                                Text(
                                    text = dayLabel,
                                    fontSize = 11.sp,
                                    fontWeight = if (isSelected || isToday) FontWeight.SemiBold else FontWeight.Normal,
                                    color = when {
                                        isSelected -> AppColors.Accent
                                        isToday -> AppColors.Accent
                                        else -> AppColors.TextSecondary
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }

        // Toggle Expand/Collapse Chevron at Bottom Center
        val arrowRotation by animateFloatAsState(
            targetValue = if (isExpanded) 180f else 0f,
            animationSpec = spring(
                dampingRatio = Spring.DampingRatioMediumBouncy,
                stiffness = Spring.StiffnessMedium,
            ),
            label = "CalendarArrowRotation",
        )

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .clickable(onClick = onToggleExpanded)
                .padding(top = 4.dp),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Default.KeyboardArrowDown,
                contentDescription = stringResource(
                    if (isExpanded) R.string.action_collapse_calendar else R.string.action_expand_calendar,
                ),
                tint = AppColors.TextTertiary,
                modifier = Modifier
                    .size(20.dp)
                    .rotate(arrowRotation),
            )
        }
    }
}
