package org.yaop.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.core.model.CanonicalTypeIds
import org.yaop.ui.theme.LineIcons

/** Line icon of a built-in type, the same drawing the web uses (`web/src/components/Icon.tsx`). */
fun typeLineIcon(typeId: String?): ImageVector? = when (typeId) {
    CanonicalTypeIds.NOTE -> LineIcons.Note
    CanonicalTypeIds.JOURNAL -> LineIcons.Journal
    CanonicalTypeIds.PROJECT -> LineIcons.Project
    CanonicalTypeIds.BOOK -> LineIcons.Book
    CanonicalTypeIds.WEB -> LineIcons.Web
    CanonicalTypeIds.PERSON -> LineIcons.Person
    CanonicalTypeIds.TASK -> LineIcons.Task
    CanonicalTypeIds.HABIT -> LineIcons.Habit
    CanonicalTypeIds.IMAGE -> LineIcons.Image
    CanonicalTypeIds.AUDIO -> LineIcons.Audio
    CanonicalTypeIds.PDF -> LineIcons.Pdf
    CanonicalTypeIds.SET, CanonicalTypeIds.COLLECTION -> LineIcons.Set
    CanonicalTypeIds.TAG -> LineIcons.Tag
    CanonicalTypeIds.WHITEBOARD -> LineIcons.Canvas
    else -> null
}

/** Tone of a built-in type (web `.type-chip-*`); user types fall back to [fallback]. */
fun typeTone(typeId: String?, fallback: Color = Color(0xFF64748B)): Color = when (typeId) {
    CanonicalTypeIds.JOURNAL -> Color(0xFF0284C7)
    CanonicalTypeIds.PROJECT -> Color(0xFFEA580C)
    CanonicalTypeIds.BOOK -> Color(0xFF7C3AED)
    CanonicalTypeIds.AUDIO -> Color(0xFF16A34A)
    CanonicalTypeIds.PERSON -> Color(0xFFF97316)
    CanonicalTypeIds.WEB -> Color(0xFF0D9488)
    CanonicalTypeIds.IMAGE -> Color(0xFFE11D48)
    CanonicalTypeIds.PDF -> Color(0xFF334155)
    CanonicalTypeIds.TAG -> Color(0xFF059669)
    CanonicalTypeIds.NOTE -> Color(0xFF78716C)
    CanonicalTypeIds.SET, CanonicalTypeIds.COLLECTION -> Color(0xFF4F46E5)
    CanonicalTypeIds.WHITEBOARD -> Color(0xFFDB2777)
    CanonicalTypeIds.TASK -> Color(0xFFD97706)
    CanonicalTypeIds.HABIT -> Color(0xFF0D9488)
    else -> fallback
}

/**
 * Tinted rounded square holding the type's line icon (web `TypeChip`). A user type without a
 * built-in drawing shows its emoji.
 */
@Composable
fun TypeChip(
    typeId: String?,
    size: Dp,
    modifier: Modifier = Modifier,
    emoji: String? = null,
    icon: ImageVector? = typeLineIcon(typeId),
    tone: Color = typeTone(typeId),
) {
    val shape = RoundedCornerShape(size * 0.3f)
    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(tone.copy(alpha = 0.15f), shape),
        contentAlignment = Alignment.Center,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = tone, modifier = Modifier.size(size * 0.58f))
        } else {
            Text(text = emoji?.takeIf { it.isNotBlank() } ?: "•", fontSize = (size.value * 0.5f).sp)
        }
    }
}

/**
 * An object's mark in lists: the type's line icon, unless the user picked an emoji of their own
 * (anything other than the type's default), which is kept.
 */
@Composable
fun ObjectGlyph(obj: org.yaop.core.model.PkmObject, size: Dp, modifier: Modifier = Modifier) {
    val emoji = obj.icon?.emoji?.takeIf { it.isNotBlank() }
    val typeDefault = org.yaop.core.model.DefaultTypes.ALL.find { it.id == obj.typeId }?.icon?.emoji
    val custom = emoji != null && emoji != typeDefault && typeLineIcon(obj.typeId) != null
    if (custom) {
        Box(modifier.size(size), contentAlignment = Alignment.Center) {
            Text(text = emoji!!, fontSize = (size.value * 0.68f).sp)
        }
    } else {
        TypeChip(typeId = obj.typeId, size = size, modifier = modifier, emoji = emoji)
    }
}
