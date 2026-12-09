package org.yaop.ui.spaces

import org.yaop.ui.common.DesignModalBottomSheet
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.staggeredgrid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.toColorInt
import org.yaop.R
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.ObjectType
import org.yaop.ui.common.localizedName
import org.yaop.ui.theme.AppColors

private val PRESET_CREATE_EMOJIS = listOf(
    "📝", "📅", "📚", "✅", "💡", "📁", "🌐", "🎯",
    "🚀", "🧠", "⭐", "📌", "🎨", "🔬", "💻", "🔥",
    "👤", "📖", "🏷️", "💼", "✨", "🎵", "📷", "☕",
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateObjectDialog(
    types: List<ObjectType>,
    initialTypeId: String,
    onDismiss: () -> Unit,
    initialTitle: String = "",
    onCreate: (typeId: String, title: String, emoji: String) -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var selectedTypeId by remember { mutableStateOf(initialTypeId) }
    var titleQuery by remember { mutableStateOf(initialTitle) }
    val selectedType = remember(types, selectedTypeId) {
        types.find { it.id == selectedTypeId } ?: types.firstOrNull() ?: DefaultTypes.NOTE
    }
    var currentEmoji by remember(selectedType) { mutableStateOf(selectedType.icon.emoji ?: "📝") }
    var showEmojiPicker by remember { mutableStateOf(false) }
    val haptic = LocalHapticFeedback.current
    val untitledDefault = stringResource(R.string.untitled_object)

    // Filter types efficiently: if user typed something that matches a type name, prioritize it; otherwise show all
    val filteredTypes = remember(types, titleQuery) {
        val q = titleQuery.trim()
        if (q.isBlank()) {
            types
        } else {
            val matchingTypes = types.filter { it.name.contains(q, ignoreCase = true) }
            if (matchingTypes.isNotEmpty()) matchingTypes else types
        }
    }

    fun submitCreate(typeId: String = selectedTypeId) {
        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        val finalTitle = titleQuery.trim().ifBlank { untitledDefault }
        val targetType = types.find { it.id == typeId } ?: selectedType
        val finalEmoji = if (typeId == selectedTypeId) currentEmoji else (targetType.icon.emoji ?: "📝")
        onCreate(typeId, finalTitle, finalEmoji)
    }

    DesignModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(top = 10.dp, bottom = 6.dp)
                    .size(width = 36.dp, height = 4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(AppColors.BorderHover, RoundedCornerShape(2.dp)),
            )
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // 1. Header: Title & Close Button
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = stringResource(R.string.dialog_create_object_title),
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = AppColors.TextPrimary,
                )

                IconButton(
                    onClick = onDismiss,
                    modifier = Modifier.size(32.dp),
                ) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = stringResource(R.string.action_close),
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }

            // 2. Single Smart Title/Filter Input Card (Unified, no competing inputs)
            val typeColor = runCatching { Color(selectedType.colorHex.toColorInt()) }
                .getOrDefault(AppColors.Accent)

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(AppColors.Surface, RoundedCornerShape(14.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(14.dp))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    // Clickable Emoji Picker Avatar
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(typeColor.copy(alpha = 0.18f), CircleShape)
                            .border(1.dp, typeColor.copy(alpha = 0.45f), CircleShape)
                            .clickable { showEmojiPicker = !showEmojiPicker },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(text = currentEmoji, fontSize = 20.sp)
                    }

                    // Unified Title input with IME Done
                    BasicTextField(
                        value = titleQuery,
                        onValueChange = { titleQuery = it },
                        singleLine = true,
                        textStyle = TextStyle(
                            color = AppColors.TextPrimary,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Medium,
                        ),
                        cursorBrush = SolidColor(AppColors.Accent),
                        keyboardOptions = KeyboardOptions(
                            imeAction = ImeAction.Done,
                            capitalization = KeyboardCapitalization.Sentences,
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = { submitCreate() },
                        ),
                        decorationBox = { innerTextField ->
                            if (titleQuery.isEmpty()) {
                                Text(
                                    text = stringResource(R.string.placeholder_title_example),
                                    fontSize = 14.sp,
                                    color = AppColors.TextTertiary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            innerTextField()
                        },
                        modifier = Modifier.weight(1f),
                    )

                    if (titleQuery.isNotEmpty()) {
                        IconButton(
                            onClick = { titleQuery = "" },
                            modifier = Modifier.size(24.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Default.Close,
                                contentDescription = null,
                                tint = AppColors.TextTertiary,
                                modifier = Modifier.size(14.dp),
                            )
                        }
                    }
                }
            }

            // Collapsible Emoji Quick Selector
            AnimatedVisibility(
                visible = showEmojiPicker,
                enter = fadeIn() + expandVertically(),
                exit = fadeOut() + shrinkVertically(),
            ) {
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 2.dp),
                ) {
                    items(PRESET_CREATE_EMOJIS, key = { it }) { em ->
                        val isCurrent = em == currentEmoji
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(CircleShape)
                                .background(
                                    if (isCurrent) AppColors.AccentSubtle else AppColors.Surface,
                                    CircleShape,
                                )
                                .border(
                                    1.dp,
                                    if (isCurrent) AppColors.Accent else AppColors.BorderSubtle,
                                    CircleShape,
                                )
                                .clickable {
                                    currentEmoji = em
                                    showEmojiPicker = false
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(text = em, fontSize = 16.sp)
                        }
                    }
                }
            }

            // Subtitle with total available count
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = stringResource(R.string.label_select_type),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextSecondary,
                )

                Text(
                    text = "${filteredTypes.size}",
                    fontSize = 11.sp,
                    color = AppColors.TextTertiary,
                )
            }

            // 3. Virtualized Grid: Uses weight(1f, fill = false) so it smoothly contracts when keyboard opens!
            LazyVerticalGrid(
                columns = GridCells.Fixed(2),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f, fill = false)
                    .heightIn(max = 240.dp),
            ) {
                items(
                    items = filteredTypes,
                    key = { it.id },
                    contentType = { "type_chip" },
                ) { t ->
                    val isSel = t.id == selectedTypeId
                    val itemColor = runCatching { Color(t.colorHex.toColorInt()) }
                        .getOrDefault(AppColors.Accent)

                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(
                                if (isSel) AppColors.AccentSubtle else AppColors.Surface,
                                RoundedCornerShape(10.dp),
                            )
                            .border(
                                if (isSel) 1.5.dp else 1.dp,
                                if (isSel) AppColors.Accent else AppColors.BorderSubtle,
                                RoundedCornerShape(10.dp),
                            )
                            .clickable {
                                selectedTypeId = t.id
                                currentEmoji = t.icon.emoji ?: "📝"
                                // Direct 1-tap creation: instant, zero-friction PKM flow
                                submitCreate(t.id)
                            }
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(26.dp)
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(itemColor.copy(alpha = 0.22f), RoundedCornerShape(6.dp)),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = t.icon.emoji ?: "📝",
                                    fontSize = 13.sp,
                                )
                            }

                            Text(
                                text = t.localizedName(),
                                fontSize = 13.sp,
                                fontWeight = if (isSel) FontWeight.Bold else FontWeight.Medium,
                                color = if (isSel) AppColors.Accent else AppColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )

                            if (isSel) {
                                Icon(
                                    imageVector = Icons.Default.Check,
                                    contentDescription = null,
                                    tint = AppColors.Accent,
                                    modifier = Modifier.size(15.dp),
                                )
                            }
                        }
                    }
                }
            }

            // 4. Fixed-height Action Button: Guaranteed 48dp, NEVER squished by keyboard
            Button(
                onClick = { submitCreate() },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = AppColors.Accent,
                    contentColor = AppColors.Background,
                ),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        imageVector = Icons.Default.Add,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Text(
                        text = stringResource(R.string.create_object_action, selectedType.localizedName()),
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                    )
                }
            }
        }
    }
}

/** Small accent pill with a "+" icon: the one create button of Spaces (type feeds, catalog). */
@Composable
internal fun AccentAddPill(label: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(AppColors.AccentSubtle, RoundedCornerShape(8.dp))
            .border(1.dp, AppColors.Accent.copy(alpha = 0.45f), RoundedCornerShape(8.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(
            imageVector = Icons.Default.Add,
            contentDescription = null,
            tint = AppColors.Accent,
            modifier = Modifier.size(14.dp),
        )
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = AppColors.Accent,
        )
    }
}

@Composable
internal fun NewTypeDialog(onDismiss: () -> Unit, onCreate: (String, String) -> Unit) {
    var name by remember { mutableStateOf("") }
    val colors = listOf("#6EAAFF", "#86E8A8", "#FFD666", "#FFB38A", "#FF8FB3", "#C2B2FF", "#7AF0D0")
    var color by remember { mutableStateOf(colors[0]) }
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.new_type)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                androidx.compose.material3.OutlinedTextField(
                    value = name, onValueChange = { name = it }, singleLine = true,
                    placeholder = { Text(stringResource(R.string.new_type_hint)) },
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    colors.forEach { c ->
                        Box(
                            Modifier.size(28.dp).clip(CircleShape).background(Color(android.graphics.Color.parseColor(c)))
                                .border(if (c == color) 2.dp else 0.dp, Color.White, CircleShape)
                                .clickable { color = c },
                        )
                    }
                }
            }
        },
        confirmButton = {
            androidx.compose.material3.TextButton(onClick = { if (name.isNotBlank()) onCreate(name.trim(), color) }) { Text(stringResource(R.string.action_create)) }
        },
        dismissButton = { androidx.compose.material3.TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } },
    )
}
