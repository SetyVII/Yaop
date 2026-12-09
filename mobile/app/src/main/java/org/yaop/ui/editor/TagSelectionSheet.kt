package org.yaop.ui.editor

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Label
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.PkmObject
import org.yaop.ui.theme.AppColors

object TagPalette {
    fun parseHexColor(hex: String?): Color? {
        if (hex.isNullOrBlank()) return null
        val cleaned = hex.trim().removePrefix("#")
        val value = cleaned.toLongOrNull(16) ?: return null
        return when (cleaned.length) {
            6 -> Color(0xFF000000L or value)
            8 -> Color(value)
            else -> null
        }
    }

    fun getColor(name: String, customHex: String? = null): Color {
        // Read as a palette name (the same on every client), drawn with its canonical shade.
        val hex = org.yaop.core.model.TagColors.displayHex(name, customHex)
        return parseHexColor(hex) ?: Color(0xFF57534E)
    }

    /**
     * Tag text on the light theme: the tag colour darkened toward the text colour, so pale tones
     * (lime, amber, sky) stay readable on a white page and on their own tinted pill.
     */
    fun getTextColor(name: String, customHex: String? = null): Color {
        val base = getColor(name, customHex)
        return lerp(base, AppColors.TextPrimary, 0.15f)
    }

    /**
     * Muted tint for the leading `#` prefix to create formal typographic hierarchy
     * between the symbol and the tag name.
     */
    fun getHashColor(name: String, customHex: String? = null): Color {
        return getTextColor(name, customHex).copy(alpha = 0.62f)
    }

    /**
     * Subtle translucent pill surface for inline block tags.
     */
    fun getPillBackground(name: String, customHex: String? = null): Color {
        val base = getColor(name, customHex)
        return base.copy(alpha = 0.14f)
    }

    /**
     * Crisp 1dp hairline border for inline block tag pills.
     */
    fun getPillBorder(name: String, customHex: String? = null): Color {
        val base = getColor(name, customHex)
        return base.copy(alpha = 0.40f)
    }

    /**
     * Refined accent dot/indicator color.
     */
    fun getAccentColor(name: String, customHex: String? = null): Color {
        val base = getColor(name, customHex)
        return lerp(base, Color.White, 0.22f)
    }

    fun getColorHex(index: Int): String = org.yaop.core.model.TagPalette.getColorHex(index)
}

data class TagItemUi(
    val id: String?,
    val name: String,
    val colorHex: String,
)

@Composable
fun TagSelectionBottomSheet(
    allTags: List<PkmObject>,
    activeBlockTags: List<String>,
    onDismiss: () -> Unit,
    onToggleTag: (name: String, colorHex: String) -> Unit,
    onCreateTag: (name: String, colorHex: String) -> Unit,
    initialQuery: String = "",
) {
    var query by remember { mutableStateOf(initialQuery) }

    val tagItems = remember(allTags) {
        allTags.map { tag ->
            TagItemUi(
                id = tag.id,
                name = tag.plainTitle,
                colorHex = org.yaop.core.model.TagColors.displayHex(tag.plainTitle, tag.icon?.colorHex),
            )
        }
    }

    val filtered = remember(query, tagItems) {
        if (query.isBlank()) {
            tagItems
        } else {
            tagItems.filter { it.name.contains(query, ignoreCase = true) }
        }
    }

    UniversalEditorBottomSheet(
        onDismiss = onDismiss,
        searchQuery = query,
        onSearchQueryChange = { query = it },
        searchPlaceholder = stringResource(R.string.search_or_create_placeholder),
        headerActionLabel = stringResource(R.string.new_tag_action),
        onHeaderActionClick = {
            val trimmed = query.trim()
            if (trimmed.isNotBlank()) {
                val colorHex = TagPalette.getColorHex(tagItems.size)
                onCreateTag(trimmed, colorHex)
            }
        },
        badgeLabel = stringResource(R.string.tags_badge),
        badgeIcon = Icons.AutoMirrored.Filled.Label,
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 380.dp)
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (filtered.isEmpty()) {
                item {
                    Text(
                        text = stringResource(R.string.no_tags_found),
                        color = AppColors.TextTertiary,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(vertical = 12.dp),
                    )
                }
            } else {
                items(filtered, key = { it.name }) { tag ->
                    val isSelected = activeBlockTags.any { it.equals(tag.name, ignoreCase = true) }
                    val tagBg = TagPalette.getPillBackground(tag.name, tag.colorHex)
                    val tagBorder = TagPalette.getPillBorder(tag.name, tag.colorHex)
                    val tagText = TagPalette.getTextColor(tag.name, tag.colorHex)
                    val tagHash = TagPalette.getHashColor(tag.name, tag.colorHex)
                    val tagAccent = TagPalette.getAccentColor(tag.name, tag.colorHex)

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onToggleTag(tag.name, tag.colorHex) }
                            .padding(vertical = 4.dp, horizontal = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(7.dp))
                                .background(AppColors.Surface, RoundedCornerShape(7.dp))
                                .background(tagBg, RoundedCornerShape(7.dp))
                                .border(1.dp, tagBorder, RoundedCornerShape(7.dp))
                                .padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "#",
                                color = tagHash,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Normal,
                            )
                            Spacer(modifier = Modifier.width(2.dp))
                            Text(
                                text = tag.name,
                                color = tagText,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }

                        Spacer(Modifier.weight(1f))

                        Box(
                            modifier = Modifier
                                .size(22.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .background(
                                    color = if (isSelected) tagAccent else Color.Transparent,
                                    shape = RoundedCornerShape(6.dp),
                                )
                                .border(
                                    border = BorderStroke(1.5.dp, if (isSelected) tagAccent else AppColors.BorderHover),
                                    shape = RoundedCornerShape(6.dp),
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (isSelected) {
                                Icon(
                                    Icons.Default.Check,
                                    contentDescription = null,
                                    tint = AppColors.Background,
                                    modifier = Modifier.size(14.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
