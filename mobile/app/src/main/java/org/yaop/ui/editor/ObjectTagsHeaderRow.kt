package org.yaop.ui.editor

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.FormatListBulleted
import androidx.compose.material.icons.automirrored.filled.Notes
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.PkmObject
import org.yaop.ui.theme.AppColors

/**
 * Top tags bar shown above the block editor on every screen
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ObjectTagsHeaderRow(
    directTagNames: List<String>,
    inferredBlockTagNames: List<String>,
    allTags: List<PkmObject>,
    onOpenTagPicker: () -> Unit,
    onNavigateToDirectTag: (String) -> Unit,
    onFocusBlockWithTag: (String) -> Unit,
    onRemoveDirectTag: (String) -> Unit,
) {
    FlowRow(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // "Etiquetas ≡" trigger button
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .clickable(onClick = onOpenTagPicker)
                .padding(horizontal = 4.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.tags_badge),
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = AppColors.TextSecondary,
            )
            Spacer(modifier = Modifier.width(6.dp))
            Icon(
                imageVector = Icons.AutoMirrored.Filled.FormatListBulleted,
                contentDescription = stringResource(R.string.tags_badge),
                tint = AppColors.TextSecondary,
                modifier = Modifier.size(16.dp),
            )
        }

        // 1. Direct / Own tags (formal badge with color dot)
        directTagNames.forEach { tagName ->
            val tagObj = allTags.find { it.plainTitle.equals(tagName, ignoreCase = true) }
            val customHex = tagObj?.icon?.colorHex
            val tagBg = TagPalette.getPillBackground(tagName, customHex)
            val tagBorder = TagPalette.getPillBorder(tagName, customHex)
            val tagText = TagPalette.getTextColor(tagName, customHex)
            val tagAccent = TagPalette.getAccentColor(tagName, customHex)

            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(7.dp))
                    .background(AppColors.Surface, RoundedCornerShape(7.dp))
                    .background(tagBg, RoundedCornerShape(7.dp))
                    .border(BorderStroke(1.dp, tagBorder), RoundedCornerShape(7.dp))
                    .clickable { onNavigateToDirectTag(tagName) }
                    .padding(horizontal = 9.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(6.dp)
                        .clip(CircleShape)
                        .background(tagAccent, CircleShape),
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = tagName,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = tagText,
                )
                Spacer(modifier = Modifier.width(6.dp))
                Icon(
                    imageVector = Icons.Default.Close,
                    contentDescription = null,
                    tint = tagText.copy(alpha = 0.65f),
                    modifier = Modifier
                        .size(13.dp)
                        .clickable { onRemoveDirectTag(tagName) },
                )
            }
        }

        // 2. Inferred tags from blocks inside this object (formal outlined style with block icon & # hierarchy)
        inferredBlockTagNames.forEach { tagName ->
            val tagObj = allTags.find { it.plainTitle.equals(tagName, ignoreCase = true) }
            val customHex = tagObj?.icon?.colorHex
            val tagBg = TagPalette.getPillBackground(tagName, customHex)
            val tagBorder = TagPalette.getPillBorder(tagName, customHex)
            val tagText = TagPalette.getTextColor(tagName, customHex)
            val tagHash = TagPalette.getHashColor(tagName, customHex)

            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(7.dp))
                    .background(AppColors.Surface, RoundedCornerShape(7.dp))
                    .background(tagBg, RoundedCornerShape(7.dp))
                    .border(BorderStroke(1.dp, tagBorder), RoundedCornerShape(7.dp))
                    .clickable { onFocusBlockWithTag(tagName) }
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Filled.Notes,
                    contentDescription = null,
                    tint = tagHash,
                    modifier = Modifier.size(12.dp),
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = "#",
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Normal,
                    color = tagHash,
                )
                Spacer(modifier = Modifier.width(1.dp))
                Text(
                    text = tagName,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = tagText,
                )
            }
        }
    }
}
