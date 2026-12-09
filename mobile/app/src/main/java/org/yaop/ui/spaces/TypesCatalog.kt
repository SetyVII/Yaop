package org.yaop.ui.spaces

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.staggeredgrid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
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
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.toColorInt
import org.yaop.R
import org.yaop.core.model.ObjectType
import org.yaop.ui.common.TypeChip
import org.yaop.ui.common.localizedName
import org.yaop.ui.common.typeTone
import org.yaop.ui.theme.AppColors

@Composable
internal fun TypesCatalogView(
    primordialTypes: List<ObjectType>,
    customTypes: List<ObjectType>,
    typeCounts: Map<String, Int>,
    isTablet: Boolean,
    onSelectType: (ObjectType) -> Unit,
    onQuickCreateType: (ObjectType) -> Unit,
    onCreateType: (String, String) -> Unit,
) {
    var showNewType by remember { mutableStateOf(false) }
    if (showNewType) NewTypeDialog(onDismiss = { showNewType = false }, onCreate = { n, c -> showNewType = false; onCreateType(n, c) })
    LazyVerticalGrid(
        columns = if (isTablet) GridCells.Adaptive(minSize = 280.dp) else GridCells.Fixed(1),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = PaddingValues(bottom = 120.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Row(modifier = Modifier.padding(vertical = 4.dp)) {
                AccentAddPill(label = stringResource(R.string.new_type), onClick = { showNewType = true })
            }
        }
        item(span = { GridItemSpan(maxLineSpan) }) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 2.dp, bottom = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = stringResource(R.string.home_section_primordial_types),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = AppColors.TextSecondary,
                )
                Text(
                    text = stringResource(R.string.home_types_tap_hint),
                    fontSize = 11.sp,
                    color = AppColors.TextTertiary,
                )
            }
        }

        items(primordialTypes, key = { "cat_prim_${it.id}" }) { type ->
            val canonical = type.id
            val count = typeCounts[canonical] ?: typeCounts[type.id] ?: 0
            TypeDirectoryRow(
                type = type,
                count = count,
                onClick = { onSelectType(type) },
                onQuickAdd = { onQuickCreateType(type) },
            )
        }

        if (customTypes.isNotEmpty()) {
            item(span = { GridItemSpan(maxLineSpan) }) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 12.dp, bottom = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = stringResource(R.string.home_section_standard_types),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = AppColors.TextSecondary,
                    )
                    Text(
                        text = "${customTypes.size}",
                        fontSize = 11.sp,
                        color = AppColors.TextTertiary,
                    )
                }
            }

            items(customTypes, key = { "cat_cust_${it.id}" }) { type ->
                val canonical = type.id
                val count = typeCounts[canonical] ?: typeCounts[type.id] ?: 0
                TypeDirectoryRow(
                    type = type,
                    count = count,
                    onClick = { onSelectType(type) },
                    onQuickAdd = { onQuickCreateType(type) },
                )
            }
        }
    }
}

@Composable
private fun TypeDirectoryRow(
    type: ObjectType,
    count: Int,
    onClick: () -> Unit,
    onQuickAdd: () -> Unit,
) {
    val typeColor = runCatching { Color(type.colorHex.toColorInt()) }
        .getOrDefault(AppColors.Accent)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(AppColors.Surface, RoundedCornerShape(12.dp))
            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(11.dp),
            modifier = Modifier.weight(1f),
        ) {
            TypeChip(
                typeId = type.id,
                size = 30.dp,
                emoji = type.icon.emoji,
                tone = typeTone(type.id, typeColor),
            )

            Text(
                text = type.localizedName(),
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = "$count",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextSecondary,
            )

            Box(
                modifier = Modifier
                    .size(26.dp)
                    .clip(RoundedCornerShape(7.dp))
                    .background(AppColors.SurfaceElevated, RoundedCornerShape(7.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(7.dp))
                    .clickable(onClick = onQuickAdd),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Default.Add,
                    contentDescription = stringResource(R.string.create_object_action, type.localizedName()),
                    tint = AppColors.TextSecondary,
                    modifier = Modifier.size(14.dp),
                )
            }
        }
    }
}

@Composable
internal fun TypeFilterChip(
    type: ObjectType,
    count: Int,
    isSelected: Boolean,
    onClick: () -> Unit,
) {
    val typeColor = runCatching { Color(type.colorHex.toColorInt()) }
        .getOrDefault(AppColors.Accent)

    val scale by animateFloatAsState(
        targetValue = if (isSelected) 1.03f else 1.0f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium),
        label = "ChipScale",
    )

    Box(
        modifier = Modifier
            .scale(scale)
            .clip(RoundedCornerShape(10.dp))
            .background(
                color = if (isSelected) typeColor.copy(alpha = 0.22f) else AppColors.Surface,
                shape = RoundedCornerShape(10.dp),
            )
            .border(
                width = 1.dp,
                color = if (isSelected) typeColor.copy(alpha = 0.7f) else AppColors.BorderSubtle,
                shape = RoundedCornerShape(10.dp),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 6.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (!type.icon.emoji.isNullOrBlank()) {
                Text(text = type.icon.emoji, fontSize = 12.sp)
            }
            Text(
                text = type.localizedName(),
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (isSelected) AppColors.TextPrimary else AppColors.TextSecondary,
            )
            if (count > 0) {
                Text(
                    text = "$count",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (isSelected) typeColor else AppColors.TextTertiary,
                )
            }
        }
    }
}
