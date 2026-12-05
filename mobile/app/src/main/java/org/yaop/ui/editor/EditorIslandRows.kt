package org.yaop.ui.editor

// Single-row toolbar contents (Dynamic Island) for the FORMAT, COLOR and SELECTION modes of
// BlockListEditor. They only draw and report taps: the editor owns the blocks and the state.

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.FormatIndentDecrease
import androidx.compose.material.icons.automirrored.filled.FormatIndentIncrease
import androidx.compose.material.icons.automirrored.filled.KeyboardReturn
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.FormatBold
import androidx.compose.material.icons.filled.FormatColorFill
import androidx.compose.material.icons.filled.FormatColorText
import androidx.compose.material.icons.filled.FormatItalic
import androidx.compose.material.icons.filled.FormatStrikethrough
import androidx.compose.material.icons.filled.FormatUnderlined
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Link
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.SpanColorPalette
import org.yaop.ui.theme.AppColors

@Composable
internal fun FormatIslandRow(
    activeTokenIds: Set<String>,
    activeRangeTextColor: String?,
    activeRangeBgColor: String?,
    onBack: () -> Unit,
    onInsertLineBreak: () -> Unit,
    onToggleFormat: (tokenId: String) -> Unit,
    onOpenLinkPicker: () -> Unit,
    onOpenColor: (background: Boolean) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "back_normal",
                title = stringResource(R.string.back),
                icon = Icons.AutoMirrored.Filled.ArrowBack,
                onClick = onBack,
            ),
        )
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "fmt_line_break",
                title = stringResource(R.string.action_line_break),
                icon = Icons.AutoMirrored.Filled.KeyboardReturn,
                tint = AppColors.Accent,
                onClick = onInsertLineBreak,
            ),
        )
        FormatToggleButton("fmt_bold", "bold", R.string.action_bold, Icons.Filled.FormatBold, activeTokenIds, onToggleFormat)
        FormatToggleButton("fmt_italic", "italic", R.string.action_italic, Icons.Filled.FormatItalic, activeTokenIds, onToggleFormat)
        FormatToggleButton(
            "fmt_underline", "underline", R.string.action_underline, Icons.Filled.FormatUnderlined, activeTokenIds, onToggleFormat,
        )
        FormatToggleButton(
            "fmt_strike", "strike", R.string.action_strikethrough, Icons.Filled.FormatStrikethrough, activeTokenIds, onToggleFormat,
        )
        FormatToggleButton("fmt_code", "inline_code", R.string.action_inline_code, Icons.Filled.Code, activeTokenIds, onToggleFormat)
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "fmt_text_color",
                title = stringResource(R.string.action_text_color),
                icon = Icons.Filled.FormatColorText,
                tint = activeRangeTextColor?.let { EditorColorPalette.resolveTextColor(it) } ?: AppColors.Accent,
                isActive = activeRangeTextColor != null,
                onClick = { onOpenColor(false) },
            ),
        )
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "fmt_bg_color",
                title = stringResource(R.string.action_bg_color),
                icon = Icons.Filled.FormatColorFill,
                tint = activeRangeBgColor?.let { EditorColorPalette.resolveTextColor(it) } ?: AppColors.TextSecondary,
                isActive = activeRangeBgColor != null || "highlight" in activeTokenIds,
                onClick = { onOpenColor(true) },
            ),
        )
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "fmt_link",
                title = stringResource(R.string.action_link),
                icon = Icons.Filled.Link,
                tint = AppColors.Accent,
                onClick = onOpenLinkPicker,
            ),
        )
    }
}

@Composable
private fun FormatToggleButton(
    id: String,
    tokenId: String,
    titleRes: Int,
    icon: ImageVector,
    activeTokenIds: Set<String>,
    onToggleFormat: (tokenId: String) -> Unit,
) {
    EditorToolbarButton(
        action = EditorToolbarAction(
            id = id,
            title = stringResource(titleRes),
            icon = icon,
            isActive = tokenId in activeTokenIds,
            onClick = { onToggleFormat(tokenId) },
        ),
    )
}

/**
 * Text or background colour picker. [onPickColor] gets the colour name and whether it is the one
 * already applied (tapping it again removes it).
 */
@Composable
internal fun ColorIslandRow(
    background: Boolean,
    activeRangeTextColor: String?,
    activeRangeBgColor: String?,
    onBack: () -> Unit,
    onBackgroundChange: (Boolean) -> Unit,
    onClearColor: () -> Unit,
    onPickColor: (colorName: String, isActive: Boolean) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "back_fmt",
                title = stringResource(R.string.back),
                icon = Icons.AutoMirrored.Filled.ArrowBack,
                onClick = onBack,
            ),
        )
        ToolbarChip(
            label = stringResource(R.string.action_text_color),
            leadingIcon = Icons.Filled.FormatColorText,
            isAccent = !background,
            isActive = !background,
            onClick = { onBackgroundChange(false) },
        )
        ToolbarChip(
            label = stringResource(R.string.action_bg_color),
            leadingIcon = Icons.Filled.FormatColorFill,
            isAccent = background,
            isActive = background,
            onClick = { onBackgroundChange(true) },
        )
        ToolbarChip(
            label = stringResource(R.string.action_clear_color),
            onClick = onClearColor,
        )
        SpanColorPalette.ALL_NAMED.forEach { colorName ->
            val textColor = EditorColorPalette.resolveTextColor(colorName) ?: AppColors.Accent
            val bgColor = EditorColorPalette.resolveBackgroundColor(colorName) ?: AppColors.SurfaceElevated
            val isCurrentColorActive = if (background) {
                activeRangeBgColor.equals(colorName, ignoreCase = true)
            } else {
                activeRangeTextColor.equals(colorName, ignoreCase = true)
            }

            Box(
                modifier = Modifier
                    .size(30.dp)
                    .clip(CircleShape)
                    .background(
                        if (background) bgColor.copy(alpha = 0.85f) else AppColors.SurfaceElevated,
                        CircleShape,
                    )
                    .border(
                        width = if (isCurrentColorActive) 2.dp else 1.dp,
                        color = if (isCurrentColorActive) AppColors.Accent else if (background) textColor.copy(alpha = 0.6f) else textColor.copy(alpha = 0.5f),
                        shape = CircleShape,
                    )
                    .clickable { onPickColor(colorName, isCurrentColorActive) },
                contentAlignment = Alignment.Center,
            ) {
                if (background) {
                    if (isCurrentColorActive) {
                        Icon(
                            imageVector = Icons.Filled.Check,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(14.dp),
                        )
                    }
                } else {
                    Text(
                        text = "A",
                        color = textColor,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
}

/**
 * Actions on the selected blocks. [onEdit] gets a pure edit of (blocks, selected ids) and commits
 * its result; copy and delete stay with the editor because they also end the selection.
 */
@Composable
internal fun SelectionIslandRow(
    selectedCount: Int,
    singleImage: Block.Image?,
    allGrouped: Boolean,
    onClose: () -> Unit,
    onEdit: ((List<Block>, Set<String>) -> List<Block>) -> Unit,
    onSetImageWidth: (Block.Image, Float) -> Unit,
    onCopy: (asMarkdown: Boolean) -> Unit,
    onDelete: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "close_selection",
                title = stringResource(R.string.back),
                icon = Icons.Filled.Close,
                onClick = onClose,
            ),
        )
        ToolbarChip(
            label = pluralStringResource(R.plurals.selection_count_badge, selectedCount, selectedCount),
            isAccent = true,
            onClick = {},
        )
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "sel_up",
                title = stringResource(R.string.action_move_up),
                icon = Icons.Filled.KeyboardArrowUp,
                onClick = { onEdit { blocks, ids -> BlockOperations.moveBlocks(blocks, ids, -1) } },
            ),
        )
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "sel_down",
                title = stringResource(R.string.action_move_down),
                icon = Icons.Filled.KeyboardArrowDown,
                onClick = { onEdit { blocks, ids -> BlockOperations.moveBlocks(blocks, ids, 1) } },
            ),
        )
        if (singleImage != null) {
            listOf(
                0.25f to stringResource(R.string.image_width_25),
                0.50f to stringResource(R.string.image_width_50),
                0.75f to stringResource(R.string.image_width_75),
                1.00f to stringResource(R.string.image_width_100),
            ).forEach { (w, label) ->
                ToolbarChip(
                    label = label,
                    isActive = singleImage.widthPercent == w,
                    onClick = { onSetImageWidth(singleImage, w) },
                )
            }
        }
        ToolbarChip(
            label = if (allGrouped) {
                stringResource(R.string.action_ungroup_blocks)
            } else {
                stringResource(R.string.action_group_blocks)
            },
            leadingEmoji = "▣",
            onClick = { onEdit { blocks, ids -> BlockOperations.toggleGroupBlocks(blocks, ids) } },
        )
        ToolbarChip(
            label = stringResource(R.string.action_duplicate_block),
            leadingIcon = Icons.Filled.ContentCopy,
            onClick = { onEdit { blocks, ids -> BlockOperations.duplicateBlocks(blocks, ids) } },
        )
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "sel_indent",
                title = stringResource(R.string.kb_action_indent),
                icon = Icons.AutoMirrored.Filled.FormatIndentIncrease,
                onClick = { onEdit { blocks, ids -> BlockOperations.indentBlocks(blocks, ids, 1) } },
            ),
        )
        EditorToolbarButton(
            action = EditorToolbarAction(
                id = "sel_outdent",
                title = stringResource(R.string.kb_action_outdent),
                icon = Icons.AutoMirrored.Filled.FormatIndentDecrease,
                onClick = { onEdit { blocks, ids -> BlockOperations.indentBlocks(blocks, ids, -1) } },
            ),
        )
        ToolbarChip(
            label = stringResource(R.string.action_copy_markdown),
            onClick = { onCopy(true) },
        )
        ToolbarChip(
            label = stringResource(R.string.action_copy_text),
            onClick = { onCopy(false) },
        )
        ToolbarChip(
            label = stringResource(R.string.action_delete_block),
            leadingIcon = Icons.Filled.Delete,
            chipColor = AppColors.Danger,
            onClick = onDelete,
        )
    }
}
