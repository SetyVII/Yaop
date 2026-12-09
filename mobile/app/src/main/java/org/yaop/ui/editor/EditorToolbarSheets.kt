package org.yaop.ui.editor

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.ui.theme.AppColors

@Composable
internal fun EditorToolbarOverflowSheet(
    actions: List<EditorToolbarAction>,
    onDismiss: () -> Unit,
) {
    UniversalEditorBottomSheet(
        onDismiss = onDismiss,
        headerTitle = stringResource(R.string.toolbar_overflow),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .heightIn(max = 420.dp)
                .verticalScroll(rememberScrollState()),
        ) {
            EditorToolbarSection.entries.forEach { section ->
                val sectionActions = actions.filter { it.section == section }
                if (sectionActions.isEmpty()) return@forEach
                Text(
                    text = toolbarSectionLabel(section).uppercase(),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextSecondary,
                    modifier = Modifier.padding(start = 18.dp, top = 14.dp, bottom = 4.dp),
                )
                HorizontalDivider(color = AppColors.BorderSubtle)
                sectionActions.forEach { action ->
                    EditorToolbarSheetRow(
                        action = action,
                        onDismiss = onDismiss,
                    )
                }
            }
        }
    }
}

@Composable
internal fun EditorToolbarSubmenuSheet(
    action: EditorToolbarAction,
    onDismiss: () -> Unit,
) {
    UniversalEditorBottomSheet(
        onDismiss = onDismiss,
        headerTitle = action.title,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding(),
        ) {
            action.submenu.orEmpty().forEach { item ->
                val itemTint = if (item.isActive) AppColors.Accent else AppColors.TextPrimary
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            item.onClick()
                            onDismiss()
                        }
                        .padding(horizontal = 18.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    if (item.icon != null) {
                        Icon(
                            imageVector = item.icon,
                            contentDescription = item.title,
                            tint = itemTint,
                            modifier = Modifier.size(20.dp),
                        )
                    } else if (item.glyph != null) {
                        Text(
                            text = item.glyph,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = itemTint,
                        )
                    }
                    Text(
                        text = item.title,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium,
                        color = AppColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    if (item.isActive) {
                        Icon(
                            imageVector = Icons.Filled.Check,
                            contentDescription = null,
                            tint = AppColors.Accent,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EditorToolbarSheetRow(
    action: EditorToolbarAction,
    onDismiss: () -> Unit,
) {
    val tint = if (action.isActive) AppColors.Accent else (action.tint ?: AppColors.TextPrimary)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable {
                action.onClick()
                onDismiss()
            }
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(34.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(AppColors.Surface, RoundedCornerShape(8.dp)),
            contentAlignment = Alignment.Center,
        ) {
            if (action.icon != null) {
                Icon(
                    imageVector = action.icon,
                    contentDescription = null,
                    tint = tint,
                    modifier = Modifier.size(18.dp),
                )
            } else if (action.glyph != null) {
                Text(
                    text = action.glyph,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.SansSerif,
                    color = tint,
                )
            }
        }
        Spacer(modifier = Modifier.size(12.dp))
        Text(
            text = action.title,
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium,
            color = AppColors.TextPrimary,
        )
    }
}

@Composable
private fun toolbarSectionLabel(section: EditorToolbarSection): String = when (section) {
    EditorToolbarSection.STYLE -> stringResource(R.string.toolbar_section_style)
    EditorToolbarSection.LISTS -> stringResource(R.string.toolbar_section_lists)
    EditorToolbarSection.OBJECTS -> stringResource(R.string.toolbar_section_objects)
    EditorToolbarSection.BLOCKS -> stringResource(R.string.toolbar_section_blocks)
    EditorToolbarSection.MATH -> stringResource(R.string.toolbar_section_math)
    EditorToolbarSection.CODE -> stringResource(R.string.toolbar_section_code)
    EditorToolbarSection.TABLE -> stringResource(R.string.toolbar_section_table)
}
