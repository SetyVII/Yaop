package org.yaop.ui.share

import org.yaop.ui.common.privacyImage
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Language
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.network.LinkMediaType
import org.yaop.core.network.LinkPreviewData
import org.yaop.core.network.LinkPreviewFetcher
import org.yaop.ui.common.formatFileSize
import org.yaop.ui.theme.AppColors
import java.net.URL

@Composable
internal fun WebLinkShareBody(
    url: String,
    title: String,
    onTitleChange: (String) -> Unit,
    previewData: LinkPreviewData?,
    isFetchingPreview: Boolean,
    thumbBitmap: Bitmap?,
    downloadedThumbSize: Int?,
    isBookmark: Boolean,
    onBookmarkChange: (Boolean) -> Unit,
    isReviewed: Boolean,
    onReviewedChange: (Boolean) -> Unit,
    saveAsImageObject: Boolean,
    onSaveAsImageObjectChange: (Boolean) -> Unit,
) {
    val context = LocalContext.current
    val host = remember(url) {
        runCatching { URL(url).host.removePrefix("www.") }.getOrDefault("")
    }

    val mediaType = previewData?.mediaType ?: when {
        LinkPreviewFetcher.extractYouTubeVideoId(url) != null -> LinkMediaType.YOUTUBE
        LinkPreviewFetcher.isInstagram(url) -> if (url.contains("/reel", ignoreCase = true)) LinkMediaType.INSTAGRAM_REEL else LinkMediaType.INSTAGRAM_POST
        LinkPreviewFetcher.isReddit(url) -> if (url.contains("v.redd.it", ignoreCase = true)) LinkMediaType.REDDIT_VIDEO else LinkMediaType.REDDIT
        LinkPreviewFetcher.isFacebook(url) -> if (url.contains("/reel", ignoreCase = true) || url.contains("/watch", ignoreCase = true) || url.contains("fb.watch", ignoreCase = true)) LinkMediaType.FACEBOOK_VIDEO else LinkMediaType.FACEBOOK
        LinkPreviewFetcher.isTwitterOrX(url) -> LinkMediaType.TWITTER
        LinkPreviewFetcher.isTikTok(url) -> LinkMediaType.TIKTOK
        else -> LinkMediaType.GENERIC
    }

    val mediaBadgeText = when (mediaType) {
        LinkMediaType.YOUTUBE -> stringResource(R.string.share_media_youtube)
        LinkMediaType.INSTAGRAM_REEL -> stringResource(R.string.share_media_instagram_reel)
        LinkMediaType.INSTAGRAM_POST -> stringResource(R.string.share_media_instagram_post)
        LinkMediaType.REDDIT -> stringResource(R.string.share_media_reddit)
        LinkMediaType.REDDIT_VIDEO -> stringResource(R.string.share_media_reddit_video)
        LinkMediaType.FACEBOOK -> stringResource(R.string.share_media_facebook)
        LinkMediaType.FACEBOOK_VIDEO -> stringResource(R.string.share_media_facebook_video)
        LinkMediaType.TWITTER -> stringResource(R.string.share_media_twitter)
        LinkMediaType.TIKTOK -> stringResource(R.string.share_media_tiktok)
        LinkMediaType.GENERIC -> stringResource(R.string.share_type_weblink)
    }

    val mediaBadgeEmoji = when (mediaType) {
        LinkMediaType.YOUTUBE -> "🎬"
        LinkMediaType.INSTAGRAM_REEL -> "📸"
        LinkMediaType.INSTAGRAM_POST -> "📷"
        LinkMediaType.REDDIT -> "💬"
        LinkMediaType.REDDIT_VIDEO -> "📹"
        LinkMediaType.FACEBOOK -> "👥"
        LinkMediaType.FACEBOOK_VIDEO -> "🎥"
        LinkMediaType.TWITTER -> "🐦"
        LinkMediaType.TIKTOK -> "🎵"
        LinkMediaType.GENERIC -> "🌐"
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // Thumbnail & Title Card
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(AppColors.Surface, RoundedCornerShape(12.dp))
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
                .padding(12.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                // Media Cover Thumbnail Banner
                if (thumbBitmap != null) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(150.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(10.dp)),
                    ) {
                        Image(
                            bitmap = thumbBitmap.asImageBitmap(),
                            contentDescription = stringResource(R.string.cover_image),
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize().privacyImage(),
                        )

                        // Top-start Media Category Pill
                        Box(
                            modifier = Modifier
                                .align(Alignment.TopStart)
                                .padding(8.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .background(Color.Black.copy(alpha = 0.72f), RoundedCornerShape(6.dp))
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                Text(text = mediaBadgeEmoji, fontSize = 11.sp)
                                Text(
                                    text = mediaBadgeText,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = Color.White,
                                )
                            }
                        }

                        // Bottom-end Storage Size Pill
                        if (downloadedThumbSize != null && downloadedThumbSize > 0) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .padding(8.dp)
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(Color.Black.copy(alpha = 0.72f), RoundedCornerShape(6.dp))
                                    .padding(horizontal = 7.dp, vertical = 3.dp),
                            ) {
                                val sizeLabel = formatFileSize(downloadedThumbSize.toLong()) ?: "${downloadedThumbSize / 1024} KB"
                                Text(
                                    text = stringResource(R.string.share_cover_badge, sizeLabel),
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = Color.White,
                                )
                            }
                        }
                    }
                } else if (isFetchingPreview) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(80.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(AppColors.SurfaceElevated, RoundedCornerShape(8.dp))
                            .padding(vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            color = AppColors.Accent,
                            strokeWidth = 2.dp,
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Text(
                            text = stringResource(R.string.share_fetching_preview),
                            fontSize = 13.sp,
                            color = AppColors.TextSecondary,
                        )
                    }
                }

                // Domain & URL chip with Open in Browser option
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(
                            imageVector = Icons.Default.Language,
                            contentDescription = null,
                            tint = AppColors.Accent,
                            modifier = Modifier.size(14.dp),
                        )
                        Text(
                            text = host.ifBlank { url },
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.Accent,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }

                    IconButton(
                        onClick = {
                            runCatching {
                                context.startActivity(
                                    Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                                )
                            }
                        },
                        modifier = Modifier.size(24.dp),
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.OpenInNew,
                            contentDescription = stringResource(R.string.action_open_in_browser),
                            tint = AppColors.TextSecondary,
                            modifier = Modifier.size(14.dp),
                        )
                    }
                }

                // Editable Title
                Column {
                    Text(
                        text = stringResource(R.string.share_title_label),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        color = AppColors.TextSecondary,
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    BasicTextField(
                        value = title,
                        onValueChange = onTitleChange,
                        textStyle = TextStyle(
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary,
                        ),
                        cursorBrush = SolidColor(AppColors.Accent),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(AppColors.SurfaceElevated, RoundedCornerShape(8.dp))
                            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(8.dp))
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        decorationBox = { inner ->
                            if (title.isEmpty()) {
                                Text(
                                    text = host.ifBlank { url },
                                    fontSize = 15.sp,
                                    color = AppColors.TextTertiary,
                                )
                            }
                            inner()
                        },
                    )
                }

                // Description preview if available
                val desc = previewData?.description
                if (!desc.isNullOrBlank()) {
                    Text(
                        text = desc,
                        fontSize = 12.sp,
                        color = AppColors.TextSecondary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        // Toggles: Bookmark & Reviewed
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(AppColors.Surface, RoundedCornerShape(10.dp))
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(10.dp))
                .padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .weight(1f)
                    .clickable { onBookmarkChange(!isBookmark) }
                    .padding(vertical = 4.dp),
            ) {
                Checkbox(
                    checked = isBookmark,
                    onCheckedChange = onBookmarkChange,
                    colors = CheckboxDefaults.colors(
                        checkedColor = AppColors.Accent,
                        uncheckedColor = AppColors.BorderHover,
                    ),
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = stringResource(R.string.share_toggle_bookmark),
                    fontSize = 13.sp,
                    color = AppColors.TextPrimary,
                    fontWeight = FontWeight.Medium,
                )
            }

            Box(
                modifier = Modifier
                    .width(1.dp)
                    .height(24.dp)
                    .background(AppColors.BorderSubtle),
            )

            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .weight(1f)
                    .clickable { onReviewedChange(!isReviewed) }
                    .padding(vertical = 4.dp),
            ) {
                Checkbox(
                    checked = isReviewed,
                    onCheckedChange = onReviewedChange,
                    colors = CheckboxDefaults.colors(
                        checkedColor = AppColors.Accent,
                        uncheckedColor = AppColors.BorderHover,
                    ),
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = stringResource(R.string.share_toggle_reviewed),
                    fontSize = 13.sp,
                    color = AppColors.TextPrimary,
                    fontWeight = FontWeight.Medium,
                )
            }
        }

        // Toggle: Save cover as permanent Image Object (especially key for videos & posts)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(AppColors.Surface, RoundedCornerShape(10.dp))
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(10.dp))
                .clickable { onSaveAsImageObjectChange(!saveAsImageObject) }
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(
                checked = saveAsImageObject,
                onCheckedChange = onSaveAsImageObjectChange,
                colors = CheckboxDefaults.colors(
                    checkedColor = AppColors.Accent,
                    uncheckedColor = AppColors.BorderHover,
                ),
            )
            Spacer(modifier = Modifier.width(8.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.share_toggle_save_image_object),
                    fontSize = 13.sp,
                    color = AppColors.TextPrimary,
                    fontWeight = FontWeight.Medium,
                )
                val effectiveTitle = title.trim().ifBlank { host }
                val namedLabel = if (effectiveTitle.isNotBlank()) {
                    stringResource(
                        R.string.share_toggle_save_image_object_named,
                        stringResource(R.string.cover_of_title, effectiveTitle),
                    )
                } else {
                    stringResource(R.string.share_toggle_save_image_object_hint)
                }
                Text(
                    text = namedLabel,
                    fontSize = 11.sp,
                    color = AppColors.TextSecondary,
                )
            }
        }
    }
}
