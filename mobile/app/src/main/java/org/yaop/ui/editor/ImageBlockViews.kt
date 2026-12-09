package org.yaop.ui.editor

import org.yaop.ui.common.privacyImage
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.ZoomIn
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.PkmObject
import org.yaop.core.model.toPlainText
import org.yaop.ui.common.extractImageMime
import org.yaop.ui.common.extractImageSize
import org.yaop.ui.common.extractImageTags
import org.yaop.ui.common.formatFileSize
import org.yaop.ui.common.formatMimeShort
import org.yaop.ui.theme.AppColors
import kotlin.math.roundToInt

/** Image block: decrypted bitmap, configurable width, upload progress, caption, and tap to zoom. */
@Composable
fun ImageBlockView(
    block: Block.Image,
    modifier: Modifier = Modifier,
    refreshKey: Boolean = false,
    onTapImage: (() -> Unit)? = null,
) {
    val bitmap = rememberDecodedImage(block.assetId, refreshKey)
    val captionText = remember(block.caption) { block.caption.toPlainText() }
    Column(
        modifier = modifier
            .fillMaxWidth(block.widthPercent.coerceIn(0.25f, 1f))
            .clip(RoundedCornerShape(14.dp))
            .background(AppColors.Surface)
            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(14.dp))
            .then(
                if (onTapImage != null) Modifier.clickable(onClick = onTapImage) else Modifier,
            ),
    ) {
        val current = bitmap
        if (block.isUploading) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 120.dp)
                    .padding(16.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = stringResource(R.string.media_uploading_progress, (block.uploadProgress * 100).roundToInt()),
                    fontSize = 13.sp,
                    color = AppColors.Accent,
                )
            }
        } else if (current == null) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 120.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = stringResource(R.string.media_loading),
                    fontSize = 13.sp,
                    color = AppColors.TextTertiary,
                )
            }
        } else {
            Image(
                bitmap = current.asImageBitmap(),
                contentDescription = captionText.ifBlank { stringResource(R.string.block_type_image) },
                contentScale = ContentScale.FillWidth,
                modifier = Modifier.fillMaxWidth().privacyImage(),
            )
        }
        if (captionText.isNotBlank()) {
            Text(
                text = captionText,
                fontSize = 12.sp,
                color = AppColors.TextSecondary,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
    }
}

/**
 * Visual embedded card for an Image object referenced in the text editor via `@imagename` or `Block.ObjectEmbed`.
 * Displays the image preview, object title, type badge, format tags, zoom action, and tap-to-open object navigation.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReferencedImageBlockView(
    imageObject: PkmObject,
    assetId: String,
    modifier: Modifier = Modifier,
    refreshKey: Boolean = false,
    onTapImage: (() -> Unit)? = null,
    onOpenImageObject: (() -> Unit)? = null,
) {
    val bitmap = rememberDecodedImage(assetId, refreshKey)
    val tags = remember(imageObject) { extractImageTags(imageObject) }
    val fileSizeFormatted = remember(imageObject) { formatFileSize(extractImageSize(imageObject)) }
    val mimeShort = remember(imageObject) { formatMimeShort(extractImageMime(imageObject)) }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(AppColors.Surface, RoundedCornerShape(14.dp))
            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(14.dp)),
    ) {
        // 1. Header Bar: Emoji + Object Title + Type Badge + Open Icon
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(AppColors.SurfaceElevated)
                .clickable(enabled = onOpenImageObject != null) { onOpenImageObject?.invoke() }
                .padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f, fill = false),
            ) {
                Box(
                    modifier = Modifier
                        .size(24.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(AppColors.AccentSubtle),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = imageObject.icon?.emoji ?: "🖼️",
                        fontSize = 12.sp,
                    )
                }
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = imageObject.plainTitle.ifBlank { stringResource(R.string.block_type_image) },
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (!mimeShort.isNullOrBlank()) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(4.dp))
                            .background(AppColors.Background)
                            .padding(horizontal = 5.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = mimeShort,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextSecondary,
                        )
                    }
                }
                if (onOpenImageObject != null) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.OpenInNew,
                        contentDescription = stringResource(R.string.action_open_object),
                        tint = AppColors.Accent,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
        }

        // 2. Visual Image Container (Tap to Zoom)
        val currentBitmap = bitmap
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(AppColors.SurfaceElevated)
                .then(
                    if (onTapImage != null && currentBitmap != null) {
                        Modifier.clickable(onClick = onTapImage)
                    } else {
                        Modifier
                    }
                ),
            contentAlignment = Alignment.Center,
        ) {
            if (currentBitmap != null) {
                Image(
                    bitmap = currentBitmap.asImageBitmap(),
                    contentDescription = imageObject.plainTitle,
                    contentScale = ContentScale.FillWidth,
                    modifier = Modifier.fillMaxWidth().privacyImage(),
                )

                // Top-right floating Zoom pill
                if (onTapImage != null) {
                    Row(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(8.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .background(Color.Black.copy(alpha = 0.65f))
                            .clickable(onClick = onTapImage)
                            .padding(horizontal = 6.dp, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Default.ZoomIn,
                            contentDescription = stringResource(R.string.image_hero_zoom),
                            tint = Color.White,
                            modifier = Modifier.size(13.dp),
                        )
                        Text(
                            text = stringResource(R.string.image_hero_zoom),
                            color = Color.White,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
            } else {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(130.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = stringResource(R.string.media_loading),
                        fontSize = 12.sp,
                        color = AppColors.TextTertiary,
                    )
                }
            }
        }

        // 3. Footer with Tags & File Size (if present)
        if (tags.isNotEmpty() || !fileSizeFormatted.isNullOrBlank()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 7.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (tags.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        tags.take(3).forEach { tag ->
                            Text(
                                text = "#$tag",
                                fontSize = 11.sp,
                                color = AppColors.Accent,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                } else {
                    Spacer(modifier = Modifier.width(1.dp))
                }

                if (!fileSizeFormatted.isNullOrBlank()) {
                    Text(
                        text = fileSizeFormatted,
                        fontSize = 10.sp,
                        color = AppColors.TextTertiary,
                    )
                }
            }
        }
    }
}
