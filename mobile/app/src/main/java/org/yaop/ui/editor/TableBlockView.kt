package org.yaop.ui.editor

// Table block: editable grid of rich-text cells.

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.ui.theme.AppColors

@Composable
fun TableBlockView(
    block: Block.Table,
    onUpdate: (Block) -> Unit,
    modifier: Modifier = Modifier,
    onFocusGained: () -> Unit = {},
    onActiveColumnChange: ((Int) -> Unit)? = null,
) {
    var showTableMenu by remember { mutableStateOf(value = false) }
    val colCount = remember(block.rows) { block.rows.maxOfOrNull { it.size } ?: 2 }
    val useHorizontalScroll = colCount > 3

    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.Top,
        ) {
            val tableContainerModifier = if (useHorizontalScroll) {
                Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState())
            } else {
                Modifier.weight(1f)
            }

            Box(modifier = tableContainerModifier) {
                Column(
                    modifier = Modifier
                        .then(if (useHorizontalScroll) Modifier.width((colCount * 120).dp) else Modifier.fillMaxWidth())
                        .clip(RoundedCornerShape(6.dp))
                        .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(6.dp)),
                ) {
                    block.rows.forEachIndexed { rowIndex, row ->
                        if (rowIndex > 0) {
                            HorizontalDivider(color = AppColors.BorderSubtle, thickness = 1.dp)
                        }
                        val isHeaderRow = rowIndex == 0
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(IntrinsicSize.Min)
                                .background(
                                    if (isHeaderRow) Color(0xFFF5F4F1) else Color.Transparent,
                                ),
                        ) {
                            row.forEachIndexed { colIndex, cellText ->
                                if (colIndex > 0) {
                                    Box(
                                        modifier = Modifier
                                            .width(1.dp)
                                            .fillMaxHeight()
                                            .background(AppColors.BorderSubtle),
                                    )
                                }
                                val alignSpec = block.alignments.getOrNull(colIndex) ?: "left"
                                val textAlign = when (alignSpec) {
                                    "center" -> TextAlign.Center
                                    "right" -> TextAlign.End
                                    else -> TextAlign.Start
                                }
                                var cellValue by remember(rowIndex, colIndex) { mutableStateOf(cellText) }
                                var lastEmittedCell by remember(rowIndex, colIndex) { mutableStateOf(cellText) }
                                LaunchedEffect(cellText) {
                                    if (cellText != lastEmittedCell && cellText != cellValue) {
                                        cellValue = cellText
                                        lastEmittedCell = cellText
                                    }
                                }
                                BasicTextField(
                                    value = cellValue,
                                    onValueChange = { newVal ->
                                        cellValue = newVal
                                        if (newVal != lastEmittedCell) {
                                            lastEmittedCell = newVal
                                            val newRows = block.rows.mapIndexed { rIdx, rList ->
                                                if (rIdx == rowIndex) {
                                                    rList.mapIndexed { cIdx, cVal -> if (cIdx == colIndex) newVal else cVal }
                                                } else {
                                                    rList
                                                }
                                            }
                                            onUpdate(block.copy(rows = newRows))
                                        }
                                    },
                                    textStyle = TextStyle(
                                        fontSize = 14.sp,
                                        fontWeight = if (isHeaderRow) FontWeight.SemiBold else FontWeight.Normal,
                                        color = AppColors.TextPrimary,
                                        textAlign = textAlign,
                                    ),
                                    cursorBrush = SolidColor(AppColors.Accent),
                                    modifier = Modifier
                                        .weight(1f)
                                        .widthIn(min = 84.dp)
                                        .onFocusChanged { state ->
                                            if (state.isFocused) {
                                                onFocusGained()
                                                onActiveColumnChange?.invoke(colIndex)
                                            }
                                        }
                                        .padding(horizontal = 8.dp, vertical = 8.dp),
                                    decorationBox = { innerTextField ->
                                        if (cellValue.isEmpty()) {
                                            Text(
                                                text = stringResource(R.string.placeholder_cell),
                                                style = TextStyle(
                                                    fontSize = 14.sp,
                                                    color = AppColors.TextTertiary,
                                                    textAlign = textAlign,
                                                ),
                                                modifier = Modifier.fillMaxWidth(),
                                            )
                                        }
                                        innerTextField()
                                    },
                                )
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.width(6.dp))

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Box {
                    IconButton(
                        onClick = { showTableMenu = true },
                        modifier = Modifier.size(28.dp),
                    ) {
                        Icon(
                            Icons.Default.MoreHoriz,
                            contentDescription = stringResource(R.string.table_options),
                            tint = AppColors.TextSecondary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                    DropdownMenu(
                        expanded = showTableMenu,
                        onDismissRequest = { showTableMenu = false },
                        modifier = Modifier.background(AppColors.SurfaceElevated),
                    ) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.action_add_column), color = AppColors.TextPrimary) },
                            onClick = {
                                val newRows = block.rows.map { it + "" }
                                onUpdate(block.copy(rows = newRows))
                                showTableMenu = false
                            },
                        )
                        if ((block.rows.firstOrNull()?.size ?: 0) > 1) {
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.action_delete_column), color = AppColors.TextPrimary) },
                                onClick = {
                                    val newRows = block.rows.map { if (it.size > 1) it.dropLast(1) else it }
                                    onUpdate(block.copy(rows = newRows))
                                    showTableMenu = false
                                },
                            )
                        }
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.action_add_row), color = AppColors.TextPrimary) },
                            onClick = {
                                val cols = block.rows.firstOrNull()?.size ?: 2
                                val newRows = block.rows + listOf(List(cols) { "" })
                                onUpdate(block.copy(rows = newRows))
                                showTableMenu = false
                            },
                        )
                        if (block.rows.size > 1) {
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.action_delete_row), color = AppColors.TextPrimary) },
                                onClick = {
                                    val newRows = block.rows.dropLast(1)
                                    onUpdate(block.copy(rows = newRows))
                                    showTableMenu = false
                                },
                            )
                        }
                        HorizontalDivider(color = AppColors.BorderSubtle)
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.action_clear_table), color = AppColors.Danger) },
                            onClick = {
                                val cols = block.rows.firstOrNull()?.size ?: 2
                                val newRows = List(block.rows.size) { List(cols) { "" } }
                                onUpdate(block.copy(rows = newRows))
                                showTableMenu = false
                            },
                        )
                    }
                }

                Box(
                    modifier = Modifier
                        .width(36.dp)
                        .height(72.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(AppColors.Surface, RoundedCornerShape(14.dp))
                        .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(14.dp))
                        .clickable {
                            val newRows = block.rows.map { it + "" }
                            onUpdate(block.copy(rows = newRows))
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Default.Add,
                        contentDescription = stringResource(R.string.action_add_column),
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(end = 42.dp)
                .height(34.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(AppColors.SurfaceElevated, RoundedCornerShape(8.dp))
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(8.dp))
                .clickable {
                    val cols = block.rows.firstOrNull()?.size ?: 2
                    val newRows = block.rows + listOf(List(cols) { "" })
                    onUpdate(block.copy(rows = newRows))
                },
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                Icons.Default.Add,
                contentDescription = stringResource(R.string.action_add_row),
                tint = AppColors.TextSecondary,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}
