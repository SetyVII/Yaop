package org.yaop.ui.editor

import android.content.pm.PackageManager
import android.media.MediaRecorder
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Keyboard
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.BlockTypeKeys
import org.yaop.ui.theme.AppColors
import kotlinx.coroutines.delay
import java.io.File
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle as JavaTextStyle
import java.util.Locale

/**
 * Pattern C.1: Categorized Block Catalog Panel in the keyboard slot (for `/` and `+`).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BlockCatalogKeyboardPanel(
    filterQuery: String,
    onSelectBlockType: (String) -> Unit,
    onSwitchToKeyboard: () -> Unit,
) {
    data class CatalogEntry(
        val id: String,
        val label: String,
        val glyph: String,
        val categoryRes: Int,
    )

    val entries = listOf(
        // Text
        CatalogEntry(BlockTypeKeys.PARAGRAPH, stringResource(R.string.block_type_paragraph), "¶", R.string.block_category_text),
        CatalogEntry(BlockTypeKeys.H1, stringResource(R.string.block_type_h1), "H1", R.string.block_category_text),
        CatalogEntry(BlockTypeKeys.H2, stringResource(R.string.block_type_h2), "H2", R.string.block_category_text),
        CatalogEntry(BlockTypeKeys.H3, stringResource(R.string.block_type_h3), "H3", R.string.block_category_text),
        CatalogEntry(BlockTypeKeys.H4, stringResource(R.string.block_type_h4), "H4", R.string.block_category_text),
        CatalogEntry(BlockTypeKeys.QUOTE, stringResource(R.string.block_type_quote), "❝", R.string.block_category_text),
        CatalogEntry(BlockTypeKeys.CALLOUT, stringResource(R.string.block_type_callout), "💡", R.string.block_category_text),
        CatalogEntry(BlockTypeKeys.GROUP, stringResource(R.string.block_type_group), "▣", R.string.block_category_text),
        // Lists
        CatalogEntry(BlockTypeKeys.BULLET, stringResource(R.string.block_type_bullet), "•", R.string.block_category_lists),
        CatalogEntry(BlockTypeKeys.NUMBERED, stringResource(R.string.block_type_numbered), "1.", R.string.block_category_lists),
        CatalogEntry(BlockTypeKeys.ALPHABETIC, stringResource(R.string.block_type_alphabetic), "a.", R.string.block_category_lists),
        CatalogEntry(BlockTypeKeys.ROMAN, stringResource(R.string.block_type_roman), "Ⅰ.", R.string.block_category_lists),
        CatalogEntry(BlockTypeKeys.TODO, stringResource(R.string.block_type_todo), "☑", R.string.block_category_lists),
        CatalogEntry(BlockTypeKeys.TOGGLE, stringResource(R.string.block_type_toggle), "▶", R.string.block_category_lists),
        // Technical
        CatalogEntry(BlockTypeKeys.CODE, stringResource(R.string.block_type_code), "{ }", R.string.block_category_technical),
        CatalogEntry(BlockTypeKeys.MATH, stringResource(R.string.block_type_math), "∑", R.string.block_category_technical),
        CatalogEntry(BlockTypeKeys.TABLE, stringResource(R.string.block_type_table), "⊞", R.string.block_category_technical),
        CatalogEntry(BlockTypeKeys.DIVIDER, stringResource(R.string.block_type_divider), "—", R.string.block_category_technical),
        // Media
        CatalogEntry(BlockTypeKeys.IMAGE, stringResource(R.string.block_type_image), "🖼", R.string.block_category_media),
        CatalogEntry(BlockTypeKeys.AUDIO, stringResource(R.string.block_type_audio), "🎙", R.string.block_category_media),
        CatalogEntry(BlockTypeKeys.PDF, stringResource(R.string.block_type_pdf), "📄", R.string.block_category_media),
        // Objects & Web
        CatalogEntry(BlockTypeKeys.BOOKMARK, stringResource(R.string.block_type_bookmark), "🔖", R.string.block_category_objects),
        CatalogEntry(BlockTypeKeys.EMBED, stringResource(R.string.block_type_embed), "@", R.string.block_category_objects),
        CatalogEntry(BlockTypeKeys.CANVAS, stringResource(R.string.block_type_canvas), "🎨", R.string.block_category_objects),
    )

    val cleanFilter = filterQuery.trim().removePrefix("/")
    val filtered = remember(cleanFilter, entries) {
        if (cleanFilter.isBlank()) {
            entries
        } else {
            entries.filter {
                it.id.contains(cleanFilter, ignoreCase = true) ||
                    it.label.contains(cleanFilter, ignoreCase = true)
            }
        }
    }

    val categories = listOf(
        R.string.block_category_text,
        R.string.block_category_lists,
        R.string.block_category_technical,
        R.string.block_category_media,
        R.string.block_category_objects,
    )

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = if (cleanFilter.isNotEmpty()) {
                    "${stringResource(R.string.dialog_insert_block_title)}: /$cleanFilter"
                } else {
                    stringResource(R.string.dialog_insert_block_title)
                },
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextSecondary,
            )
            ToolbarChip(
                label = stringResource(R.string.action_switch_to_keyboard),
                leadingIcon = Icons.Filled.Keyboard,
                onClick = onSwitchToKeyboard,
            )
        }

        categories.forEach { catRes ->
            val group = filtered.filter { it.categoryRes == catRes }
            if (group.isNotEmpty()) {
                Text(
                    text = stringResource(catRes).uppercase(),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextTertiary,
                )
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    group.forEach { item ->
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(AppColors.SurfaceElevated, RoundedCornerShape(10.dp))
                                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .clickable { onSelectBlockType(item.id) }
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Text(
                                text = item.glyph,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = AppColors.Accent,
                            )
                            Text(
                                text = item.label,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                                color = AppColors.TextPrimary,
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * Pattern C.2: Inline Date Calendar Panel in the keyboard slot.
 */
@Composable
internal fun DateCalendarKeyboardPanel(
    onSelectIsoDate: (String) -> Unit,
    onSwitchToKeyboard: () -> Unit,
) {
    val configuration = LocalConfiguration.current
    val currentLocale = remember(configuration) {
        configuration.locales[0] ?: Locale.getDefault()
    }
    var currentMonth by remember { mutableStateOf(YearMonth.now()) }
    val today = remember { org.yaop.core.model.JournalDay.today() }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // Quick date chips row + switch back to keyboard
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                ToolbarChip(
                    label = stringResource(R.string.date_today),
                    leadingEmoji = "📅",
                    isAccent = true,
                    onClick = { onSelectIsoDate(today.format(DateTimeFormatter.ISO_LOCAL_DATE)) },
                )
                ToolbarChip(
                    label = stringResource(R.string.date_tomorrow),
                    onClick = { onSelectIsoDate(today.plusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE)) },
                )
                ToolbarChip(
                    label = stringResource(R.string.date_yesterday),
                    onClick = { onSelectIsoDate(today.minusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE)) },
                )
                ToolbarChip(
                    label = stringResource(R.string.date_next_monday),
                    onClick = {
                        val daysUntilMonday = ((8 - today.dayOfWeek.value) % 7).let { if (it == 0) 7 else it }
                        onSelectIsoDate(today.plusDays(daysUntilMonday.toLong()).format(DateTimeFormatter.ISO_LOCAL_DATE))
                    },
                )
            }
            Spacer(modifier = Modifier.width(6.dp))
            ToolbarChip(
                label = stringResource(R.string.action_switch_to_keyboard),
                leadingIcon = Icons.Filled.Keyboard,
                onClick = onSwitchToKeyboard,
            )
        }

        // Month navigation header
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = Icons.Filled.ChevronLeft,
                contentDescription = null,
                tint = AppColors.TextPrimary,
                modifier = Modifier
                    .size(28.dp)
                    .clip(CircleShape)
                    .clickable { currentMonth = currentMonth.minusMonths(1) }
                    .padding(4.dp),
            )
            val monthName = currentMonth.month.getDisplayName(JavaTextStyle.FULL, currentLocale)
                .replaceFirstChar { it.titlecase(currentLocale) }
            Text(
                text = "$monthName ${currentMonth.year}",
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextPrimary,
            )
            Icon(
                imageVector = Icons.Filled.ChevronRight,
                contentDescription = null,
                tint = AppColors.TextPrimary,
                modifier = Modifier
                    .size(28.dp)
                    .clip(CircleShape)
                    .clickable { currentMonth = currentMonth.plusMonths(1) }
                    .padding(4.dp),
            )
        }

        // Days grid
        val daysInMonth = currentMonth.lengthOfMonth()
        val firstDayOffset = (currentMonth.atDay(1).dayOfWeek.value - 1) // 0 = Monday
        val totalCells = firstDayOffset + daysInMonth
        val rows = (totalCells + 6) / 7

        for (r in 0 until rows) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly,
            ) {
                for (c in 0 until 7) {
                    val cellIdx = r * 7 + c
                    val dayNum = cellIdx - firstDayOffset + 1
                    if (dayNum in 1..daysInMonth) {
                        val date = currentMonth.atDay(dayNum)
                        val isToday = date == today
                        Box(
                            modifier = Modifier
                                .size(32.dp)
                                .clip(CircleShape)
                                .background(
                                    if (isToday) AppColors.Accent else AppColors.SurfaceElevated,
                                    CircleShape,
                                )
                                .clickable {
                                    onSelectIsoDate(date.format(DateTimeFormatter.ISO_LOCAL_DATE))
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = dayNum.toString(),
                                fontSize = 12.sp,
                                fontWeight = if (isToday) FontWeight.Bold else FontWeight.Medium,
                                color = if (isToday) Color.White else AppColors.TextPrimary,
                            )
                        }
                    } else {
                        Spacer(modifier = Modifier.size(32.dp))
                    }
                }
            }
        }
    }
}

/**
 * Pattern C.3: Audio Recorder Panel in the keyboard slot.
 * Keeps recording while the user scrolls through the note, with Discard / Pause / Insert controls.
 */
@Composable
internal fun AudioRecorderKeyboardPanel(
    onDiscard: () -> Unit,
    onInsertRecording: (bytes: ByteArray, durationSeconds: Int) -> Unit,
) {
    val context = LocalContext.current
    var isRecording by remember { mutableStateOf(false) }
    var isPaused by remember { mutableStateOf(false) }
    var elapsedSeconds by remember { mutableIntStateOf(0) }
    val outputFile = remember { File(context.cacheDir, "panel_rec_${System.currentTimeMillis()}.m4a") }
    var recorder by remember { mutableStateOf<MediaRecorder?>(null) }

    fun startRecorder() {
        val rec = runCatching {
            val r = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(context)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioEncodingBitRate(128_000)
            r.setAudioSamplingRate(44_100)
            r.setOutputFile(outputFile.absolutePath)
            r.prepare()
            r.start()
            r
        }.getOrNull()
        recorder = rec
        isRecording = rec != null
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            startRecorder()
        } else {
            onDiscard()
        }
    }

    LaunchedEffect(Unit) {
        val hasPerm = ContextCompat.checkSelfPermission(
            context,
            android.Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        if (hasPerm) {
            startRecorder()
        } else {
            permissionLauncher.launch(android.Manifest.permission.RECORD_AUDIO)
        }
    }

    LaunchedEffect(isRecording, isPaused) {
        while (isRecording && !isPaused) {
            delay(1000)
            elapsedSeconds++
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            runCatching { recorder?.stop() }
            runCatching { recorder?.release() }
        }
    }

    val infiniteTransition = rememberInfiniteTransition(label = "waveform")
    val wavePhase by infiniteTransition.animateFloat(
        initialValue = 0.25f,
        targetValue = 1.0f,
        animationSpec = infiniteRepeatable(tween(450), RepeatMode.Reverse),
        label = "waveAmp",
    )

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp, vertical = 18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = if (isPaused) stringResource(R.string.media_pause) else stringResource(R.string.media_recording),
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (isPaused) AppColors.TextSecondary else AppColors.Accent,
        )

        Text(
            text = formatDurationSeconds(elapsedSeconds),
            fontSize = 30.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            color = AppColors.TextPrimary,
        )

        // Animated waveform bars
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(36.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            for (bar in 0 until 24) {
                val factor = if (isPaused) 0.2f else ((bar % 5 + 1) * 0.18f * wavePhase).coerceIn(0.15f, 1f)
                Box(
                    modifier = Modifier
                        .width(4.dp)
                        .height((34 * factor).dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(AppColors.Accent, RoundedCornerShape(2.dp)),
                )
            }
        }

        // Controls: Discard | Pause/Resume | Insert
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ToolbarChip(
                label = stringResource(R.string.action_discard),
                leadingIcon = Icons.Filled.Delete,
                chipColor = AppColors.Danger,
                onClick = {
                    runCatching { recorder?.stop() }
                    runCatching { recorder?.release() }
                    recorder = null
                    outputFile.delete()
                    onDiscard()
                },
            )

            ToolbarChip(
                label = if (isPaused) stringResource(R.string.action_resume) else stringResource(R.string.media_pause),
                leadingIcon = if (isPaused) Icons.Filled.PlayArrow else Icons.Filled.Pause,
                onClick = {
                    if (isPaused) {
                        runCatching { recorder?.resume() }
                        isPaused = false
                    } else {
                        runCatching { recorder?.pause() }
                        isPaused = true
                    }
                },
            )

            ToolbarChip(
                label = stringResource(R.string.action_insert_audio),
                leadingIcon = Icons.Filled.Check,
                isAccent = true,
                onClick = {
                    runCatching { recorder?.stop() }
                    runCatching { recorder?.release() }
                    recorder = null
                    val recordedBytes = runCatching {
                        if (outputFile.exists() && outputFile.length() > 0) {
                            outputFile.readBytes()
                        } else {
                            null
                        }
                    }.getOrNull()
                    outputFile.delete()
                    if (recordedBytes != null && recordedBytes.isNotEmpty()) {
                        onInsertRecording(recordedBytes, elapsedSeconds.coerceAtLeast(1))
                    } else {
                        onDiscard()
                    }
                },
            )
        }
    }
}
