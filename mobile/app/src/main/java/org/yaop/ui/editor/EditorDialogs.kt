package org.yaop.ui.editor

import org.yaop.ui.common.DesignModalBottomSheet
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.FormatListBulleted
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Notes
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.BookmarkBorder
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.FormatListNumbered
import androidx.compose.material.icons.filled.FormatQuote
import androidx.compose.material.icons.filled.Functions
import androidx.compose.material.icons.filled.HorizontalRule
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.TableChart
import androidx.compose.material.icons.filled.Title
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.BlockTypeKeys
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectType
import org.yaop.ui.theme.AppColors

data class SlashMenuItem(
    val id: String,
    val titleRes: Int,
    val icon: ImageVector,
)

private val SLASH_MENU_ITEMS = listOf(
    SlashMenuItem(BlockTypeKeys.PARAGRAPH, R.string.block_type_paragraph, Icons.AutoMirrored.Filled.Notes),
    SlashMenuItem(BlockTypeKeys.H1, R.string.block_type_h1, Icons.Default.Title),
    SlashMenuItem(BlockTypeKeys.H2, R.string.block_type_h2, Icons.Default.Title),
    SlashMenuItem(BlockTypeKeys.H3, R.string.block_type_h3, Icons.Default.Title),
    SlashMenuItem(BlockTypeKeys.H4, R.string.block_type_h4, Icons.Default.Title),
    SlashMenuItem(BlockTypeKeys.TODO, R.string.block_type_todo, Icons.Default.CheckCircle),
    SlashMenuItem(BlockTypeKeys.BULLET, R.string.block_type_bullet, Icons.AutoMirrored.Filled.FormatListBulleted),
    SlashMenuItem(BlockTypeKeys.NUMBERED, R.string.block_type_numbered, Icons.Default.FormatListNumbered),
    SlashMenuItem(BlockTypeKeys.ALPHABETIC, R.string.block_type_alphabetic, Icons.Default.FormatListNumbered),
    SlashMenuItem(BlockTypeKeys.ROMAN, R.string.block_type_roman, Icons.Default.FormatListNumbered),
    SlashMenuItem(BlockTypeKeys.QUOTE, R.string.block_type_quote, Icons.Default.FormatQuote),
    SlashMenuItem(BlockTypeKeys.CALLOUT, R.string.block_type_callout, Icons.Default.Lightbulb),
    SlashMenuItem(BlockTypeKeys.GROUP, R.string.block_type_group, Icons.AutoMirrored.Filled.Notes),
    SlashMenuItem(BlockTypeKeys.CODE, R.string.block_type_code, Icons.Default.Code),
    SlashMenuItem(BlockTypeKeys.MATH, R.string.block_type_math, Icons.Default.Functions),
    SlashMenuItem(BlockTypeKeys.TABLE, R.string.block_type_table, Icons.Default.TableChart),
    SlashMenuItem(BlockTypeKeys.DIVIDER, R.string.block_type_divider, Icons.Default.HorizontalRule),
    SlashMenuItem(BlockTypeKeys.TOGGLE, R.string.block_type_toggle, Icons.AutoMirrored.Filled.KeyboardArrowRight),
    SlashMenuItem(BlockTypeKeys.BOOKMARK, R.string.block_type_bookmark, Icons.Default.BookmarkBorder),
    SlashMenuItem(BlockTypeKeys.IMAGE, R.string.block_type_image, Icons.Default.Image),
    SlashMenuItem(BlockTypeKeys.AUDIO, R.string.block_type_audio, Icons.Default.Mic),
    SlashMenuItem(BlockTypeKeys.PDF, R.string.block_type_pdf, Icons.Default.PictureAsPdf),
    SlashMenuItem(BlockTypeKeys.CANVAS, R.string.block_type_canvas, Icons.Default.Palette),
)

/**
 * Single universal ModalBottomSheet container for editor menus and pickers.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UniversalEditorBottomSheet(
    onDismiss: () -> Unit,
    searchQuery: String? = null,
    onSearchQueryChange: ((String) -> Unit)? = null,
    searchPlaceholder: String = "",
    headerTitle: String? = null,
    headerActionLabel: String? = null,
    onHeaderActionClick: (() -> Unit)? = null,
    badgeLabel: String? = null,
    badgeIcon: ImageVector? = null,
    skipPartiallyExpanded: Boolean = true,
    content: @Composable () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = skipPartiallyExpanded)

    DesignModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(top = 10.dp, bottom = 6.dp)
                    .size(width = 36.dp, height = 4.dp)
                    .background(AppColors.TextTertiary, RoundedCornerShape(2.dp)),
            )
        },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .wrapContentHeight()
                .padding(bottom = 24.dp),
        ) {
            if (searchQuery != null && onSearchQueryChange != null) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 6.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(AppColors.Surface, RoundedCornerShape(10.dp))
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                ) {
                    BasicTextField(
                        value = searchQuery,
                        onValueChange = onSearchQueryChange,
                        textStyle = TextStyle(color = AppColors.TextPrimary, fontSize = 15.sp),
                        cursorBrush = SolidColor(AppColors.Accent),
                        singleLine = true,
                        decorationBox = { innerTextField ->
                            if (searchQuery.isEmpty() && searchPlaceholder.isNotEmpty()) {
                                Text(
                                    text = searchPlaceholder,
                                    color = AppColors.TextTertiary,
                                    fontSize = 15.sp,
                                )
                            }
                            innerTextField()
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            if (headerTitle != null || headerActionLabel != null || badgeLabel != null) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    when {
                        headerActionLabel != null && onHeaderActionClick != null -> {
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .clickable(onClick = onHeaderActionClick)
                                    .padding(vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(
                                    Icons.Default.Add,
                                    contentDescription = null,
                                    tint = AppColors.TextPrimary,
                                    modifier = Modifier.size(18.dp),
                                )
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    text = headerActionLabel,
                                    color = AppColors.TextPrimary,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Medium,
                                )
                            }
                        }
                        headerTitle != null -> {
                            Text(
                                text = headerTitle,
                                color = AppColors.TextPrimary,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                        else -> Spacer(Modifier.width(1.dp))
                    }

                    if (badgeLabel != null) {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(AppColors.Surface, RoundedCornerShape(8.dp))
                                .border(BorderStroke(1.dp, AppColors.BorderHover), RoundedCornerShape(8.dp))
                                .padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (badgeIcon != null) {
                                Icon(
                                    badgeIcon,
                                    contentDescription = null,
                                    tint = AppColors.TextSecondary,
                                    modifier = Modifier.size(14.dp),
                                )
                                Spacer(Modifier.width(6.dp))
                            }
                            Text(
                                text = badgeLabel,
                                color = AppColors.TextSecondary,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
            }

            content()
        }
    }
}

@Composable
fun SlashMenuBottomSheet(
    onDismiss: () -> Unit,
    onSelect: (String) -> Unit,
    initialQuery: String = "",
) {
    var query by remember { mutableStateOf(initialQuery) }

    val localizedItems = SLASH_MENU_ITEMS.map { item ->
        item to stringResource(item.titleRes)
    }
    val filteredItems = remember(query, localizedItems) {
        val q = query.trim()
        if (q.isBlank()) {
            localizedItems.map { it.first }
        } else {
            localizedItems
                .filter { (item, label) ->
                    item.id.contains(q, ignoreCase = true) ||
                        label.contains(q, ignoreCase = true)
                }
                .map { it.first }
        }
    }

    UniversalEditorBottomSheet(
        onDismiss = onDismiss,
        searchQuery = query,
        onSearchQueryChange = { query = it },
        searchPlaceholder = stringResource(R.string.search_block_type_placeholder),
        headerTitle = stringResource(R.string.dialog_insert_block_title),
        badgeLabel = stringResource(R.string.badge_block_types),
        badgeIcon = Icons.AutoMirrored.Filled.Notes,
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 360.dp)
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            items(filteredItems, key = { it.id }) { item ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { onSelect(item.id) }
                        .padding(vertical = 9.dp, horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Surface(
                        shape = CircleShape,
                        color = AppColors.Surface,
                        modifier = Modifier.size(32.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = item.icon,
                                contentDescription = null,
                                tint = AppColors.Accent,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                    Spacer(Modifier.width(12.dp))
                    Text(
                        text = stringResource(item.titleRes),
                        color = AppColors.TextPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
                HorizontalDivider(color = AppColors.BorderSubtle)
            }
        }
    }
}

@Composable
fun SlashMenuDialog(
    onDismiss: () -> Unit,
    onSelect: (String) -> Unit,
) {
    SlashMenuBottomSheet(onDismiss = onDismiss, onSelect = onSelect)
}

@Composable
fun ObjectMentionBottomSheet(
    objects: List<PkmObject>,
    allTypes: List<ObjectType>,
    onDismiss: () -> Unit,
    onSelect: (PkmObject) -> Unit,
    initialQuery: String = "",
    onCreateNew: ((typeId: String, title: String, emoji: String) -> Unit)? = null,
) {
    UniversalObjectLinkSelectorSheet(
        objects = objects,
        allTypes = allTypes,
        onDismiss = onDismiss,
        onSelectObject = onSelect,
        initialQuery = initialQuery,
        isLinkMode = false,
        onCreateNew = onCreateNew,
    )
}

@Composable
fun ObjectMentionDialog(
    objects: List<PkmObject>,
    allTypes: List<ObjectType>,
    onDismiss: () -> Unit,
    onSelect: (PkmObject) -> Unit,
    initialQuery: String = "",
    onCreateNew: ((typeId: String, title: String, emoji: String) -> Unit)? = null,
) {
    ObjectMentionBottomSheet(
        objects = objects,
        allTypes = allTypes,
        onDismiss = onDismiss,
        onSelect = onSelect,
        initialQuery = initialQuery,
        onCreateNew = onCreateNew,
    )
}
