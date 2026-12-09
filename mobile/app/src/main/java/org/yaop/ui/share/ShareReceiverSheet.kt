package org.yaop.ui.share

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.YaopApp
import org.yaop.R
import org.yaop.core.model.AssetMeta
import org.yaop.core.model.Block
import org.yaop.core.model.CoverSpec
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectIcon
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.toTextSpan
import org.yaop.core.network.LinkMediaType
import org.yaop.core.network.LinkPreviewData
import org.yaop.core.network.LinkPreviewFetcher
import org.yaop.core.network.NetworkPreferences
import org.yaop.core.repository.PkmRepository
import org.yaop.ui.common.createNewAudioObjectFromUri
import org.yaop.ui.common.createNewImageObjectFromUri
import org.yaop.ui.common.createNewPdfObjectFromUri
import org.yaop.ui.common.resolveFileNameFromUri
import org.yaop.ui.theme.AppColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.URL
import java.util.UUID

@Composable
fun ShareReceiverSheet(
    incomingShare: IncomingShare,
    repository: () -> PkmRepository,
    onDismiss: () -> Unit,
    onSaved: (savedObject: PkmObject, openImmediately: Boolean) -> Unit,
) {
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current

    // Common editable state
    var title by remember {
        mutableStateOf(
            when (incomingShare) {
                is IncomingShare.WebLink -> incomingShare.initialTitle.orEmpty()
                is IncomingShare.Image -> resolveFileNameFromUri(context, incomingShare.uri, "image")
                is IncomingShare.Pdf -> resolveFileNameFromUri(context, incomingShare.uri, "document").removeSuffix(".pdf")
                is IncomingShare.Audio -> resolveFileNameFromUri(context, incomingShare.uri, "audio")
                is IncomingShare.Text -> incomingShare.text.lineSequence().firstOrNull()?.take(60).orEmpty()
                is IncomingShare.MultipleImages -> context.getString(R.string.share_type_image)
                IncomingShare.Unsupported -> ""
            },
        )
    }

    // WebLink specific state
    var isBookmark by remember { mutableStateOf(false) }
    var isReviewed by remember { mutableStateOf(false) }
    var previewData by remember { mutableStateOf<LinkPreviewData?>(null) }
    var isFetchingPreview by remember { mutableStateOf(false) }
    var downloadedThumbBytes by remember { mutableStateOf<ByteArray?>(null) }
    var saveAsImageObject by remember { mutableStateOf(false) }
    var isSaving by remember { mutableStateOf(false) }

    // Fetch OpenGraph and low-res thumbnail if WebLink
    LaunchedEffect(incomingShare) {
        if (incomingShare is IncomingShare.WebLink) {
            isFetchingPreview = true
            val isKnownMediaPlatform = LinkPreviewFetcher.extractYouTubeVideoId(incomingShare.url) != null ||
                LinkPreviewFetcher.isInstagram(incomingShare.url) ||
                LinkPreviewFetcher.isReddit(incomingShare.url) ||
                LinkPreviewFetcher.isFacebook(incomingShare.url) ||
                LinkPreviewFetcher.isTwitterOrX(incomingShare.url) ||
                LinkPreviewFetcher.isTikTok(incomingShare.url)
            if (isKnownMediaPlatform) {
                saveAsImageObject = true
            }

            val allowThirdPartyProxies = NetworkPreferences.areThirdPartyProxiesAllowed(context)
            val fetched = LinkPreviewFetcher.fetch(incomingShare.url, allowThirdPartyProxies)
            previewData = fetched
            isFetchingPreview = false

            if (fetched?.title?.isNotBlank() == true && title.isBlank()) {
                title = fetched.title
            }

            val isVideoOrSocial = fetched?.mediaType in setOf(
                LinkMediaType.YOUTUBE,
                LinkMediaType.INSTAGRAM_REEL,
                LinkMediaType.INSTAGRAM_POST,
                LinkMediaType.REDDIT,
                LinkMediaType.REDDIT_VIDEO,
                LinkMediaType.FACEBOOK,
                LinkMediaType.FACEBOOK_VIDEO,
                LinkMediaType.TWITTER,
                LinkMediaType.TIKTOK,
            ) || isKnownMediaPlatform

            if (isVideoOrSocial) {
                saveAsImageObject = true
            }

            val imgUrl = fetched?.imageUrl
            if (!imgUrl.isNullOrBlank()) {
                val thumbBytes = LinkPreviewFetcher.downloadCompressedThumbnail(imgUrl)
                downloadedThumbBytes = thumbBytes
                if (thumbBytes != null && thumbBytes.isNotEmpty() && isVideoOrSocial) {
                    saveAsImageObject = true
                }
            }
        }
    }

    val thumbBitmap = remember(downloadedThumbBytes) {
        downloadedThumbBytes?.let { bytes ->
            runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size) }.getOrNull()
        }
    }

    // Dismiss when touching outside scrim
    Box(
        modifier = Modifier
            .fillMaxSize()
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onDismiss,
            ),
        contentAlignment = Alignment.BottomCenter,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .background(AppColors.SurfaceElevated, RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = { /* prevent click through */ },
                )
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 14.dp)
                .verticalScroll(rememberScrollState()),
        ) {
            // Drag handle pill
            Box(
                modifier = Modifier
                    .align(Alignment.CenterHorizontally)
                    .size(width = 36.dp, height = 4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(AppColors.BorderHover, RoundedCornerShape(2.dp)),
            )

            Spacer(modifier = Modifier.height(14.dp))

            // Header: Type badge & Close button
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    val (emoji, typeLabel) = when (incomingShare) {
                        is IncomingShare.WebLink -> "🌐" to stringResource(R.string.share_type_weblink)
                        is IncomingShare.Image, is IncomingShare.MultipleImages -> "🖼️" to stringResource(R.string.share_type_image)
                        is IncomingShare.Pdf -> "📄" to stringResource(R.string.share_type_pdf)
                        is IncomingShare.Audio -> "🎙️" to stringResource(R.string.share_type_audio)
                        is IncomingShare.Text -> "📝" to stringResource(R.string.share_type_note)
                        IncomingShare.Unsupported -> "⚠️" to stringResource(R.string.share_receiver_title)
                    }

                    Text(text = emoji, fontSize = 20.sp)
                    Text(
                        text = typeLabel,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = AppColors.TextPrimary,
                    )
                }

                IconButton(
                    onClick = onDismiss,
                    modifier = Modifier.size(32.dp),
                ) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = stringResource(R.string.action_close),
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            // Body preview based on share type
            when (incomingShare) {
                is IncomingShare.WebLink -> {
                    WebLinkShareBody(
                        url = incomingShare.url,
                        title = title,
                        onTitleChange = { title = it },
                        previewData = previewData,
                        isFetchingPreview = isFetchingPreview,
                        thumbBitmap = thumbBitmap,
                        downloadedThumbSize = downloadedThumbBytes?.size,
                        isBookmark = isBookmark,
                        onBookmarkChange = { isBookmark = it },
                        isReviewed = isReviewed,
                        onReviewedChange = { isReviewed = it },
                        saveAsImageObject = saveAsImageObject,
                        onSaveAsImageObjectChange = { saveAsImageObject = it },
                    )
                }

                is IncomingShare.Image -> {
                    SingleMediaShareBody(
                        uri = incomingShare.uri,
                        title = title,
                        onTitleChange = { title = it },
                        isImage = true,
                    )
                }

                is IncomingShare.Pdf -> {
                    SingleMediaShareBody(
                        uri = incomingShare.uri,
                        title = title,
                        onTitleChange = { title = it },
                        isImage = false,
                        iconEmoji = "📄",
                    )
                }

                is IncomingShare.Audio -> {
                    SingleMediaShareBody(
                        uri = incomingShare.uri,
                        title = title,
                        onTitleChange = { title = it },
                        isImage = false,
                        iconEmoji = "🎙️",
                    )
                }

                is IncomingShare.MultipleImages -> {
                    MultipleImagesShareBody(
                        uris = incomingShare.uris,
                        title = title,
                        onTitleChange = { title = it },
                    )
                }

                is IncomingShare.Text -> {
                    TextShareBody(
                        text = incomingShare.text,
                        title = title,
                        onTitleChange = { title = it },
                    )
                }

                IncomingShare.Unsupported -> {
                    Text(
                        text = stringResource(R.string.share_save_error_toast),
                        color = AppColors.TextSecondary,
                        fontSize = 14.sp,
                    )
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            // Action Buttons: Cancel, Save & Open, Save
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(
                    onClick = onDismiss,
                    enabled = !isSaving,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
                ) {
                    Text(
                        text = stringResource(R.string.action_cancel),
                        color = AppColors.TextSecondary,
                        fontSize = 14.sp,
                        maxLines = 1,
                    )
                }

                Spacer(modifier = Modifier.width(8.dp))

                OutlinedButton(
                    onClick = {
                        if (!isSaving) {
                            isSaving = true
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            coroutineScope.launch {
                                val saved = saveSharePayload(
                                    context = context,
                                    repository = repository(),
                                    incomingShare = incomingShare,
                                    title = title,
                                    isBookmark = isBookmark,
                                    isReviewed = isReviewed,
                                    previewData = previewData,
                                    downloadedThumbBytes = downloadedThumbBytes,
                                    saveAsImageObject = saveAsImageObject,
                                )
                                isSaving = false
                                if (saved != null) {
                                    onSaved(saved, true)
                                }
                            }
                        }
                    },
                    enabled = !isSaving && incomingShare !is IncomingShare.Unsupported,
                    // Only this button shrinks on a narrow screen: "Guardar" never wraps letter by letter.
                    modifier = Modifier.weight(1f, fill = false),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, AppColors.BorderHover),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.OpenInNew,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp),
                        tint = AppColors.TextPrimary,
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = stringResource(R.string.share_save_and_open_button),
                        color = AppColors.TextPrimary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                Spacer(modifier = Modifier.width(8.dp))

                Button(
                    onClick = {
                        if (!isSaving) {
                            isSaving = true
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            coroutineScope.launch {
                                val saved = saveSharePayload(
                                    context = context,
                                    repository = repository(),
                                    incomingShare = incomingShare,
                                    title = title,
                                    isBookmark = isBookmark,
                                    isReviewed = isReviewed,
                                    previewData = previewData,
                                    downloadedThumbBytes = downloadedThumbBytes,
                                    saveAsImageObject = saveAsImageObject,
                                )
                                isSaving = false
                                if (saved != null) {
                                    onSaved(saved, false)
                                }
                            }
                        }
                    },
                    enabled = !isSaving && incomingShare !is IncomingShare.Unsupported,
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = AppColors.Accent,
                        contentColor = Color.White,
                    ),
                ) {
                    if (isSaving) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            color = Color.White,
                            strokeWidth = 2.dp,
                        )
                    } else {
                        Text(
                            text = stringResource(R.string.share_save_button),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            softWrap = false,
                        )
                    }
                }
            }
        }
    }
}

private suspend fun saveSharePayload(
    context: Context,
    repository: PkmRepository,
    incomingShare: IncomingShare,
    title: String,
    isBookmark: Boolean,
    isReviewed: Boolean,
    previewData: LinkPreviewData?,
    downloadedThumbBytes: ByteArray?,
    saveAsImageObject: Boolean = false,
): PkmObject? = withContext(Dispatchers.IO) {
    when (incomingShare) {
        is IncomingShare.WebLink -> {
            val host = runCatching { URL(incomingShare.url).host.removePrefix("www.") }.getOrDefault("")
            val siteName = previewData?.siteName?.takeIf { it.isNotBlank() } ?: host
            val finalTitle = title.trim().ifBlank { previewData?.title?.takeIf { it.isNotBlank() } ?: host.ifBlank { "Web Link" } }

            var thumbnailAssetId: String? = null
            var createdImageObjectId: String? = null

            if (downloadedThumbBytes != null && downloadedThumbBytes.isNotEmpty()) {
                val assetId = UUID.randomUUID().toString()
                val mediaStore = (context.applicationContext as YaopApp).mediaStore
                mediaStore.saveMedia(assetId, downloadedThumbBytes, "image/webp")

                // Mandatory naming: "Portada de X" / "Cover of X" where X is the title of the video/article/post
                val coverTitle = context.getString(R.string.cover_of_title, finalTitle)
                val coverFileName = "$coverTitle.webp"

                repository.saveAsset(
                    AssetMeta(
                        id = assetId,
                        name = coverFileName,
                        mimeType = "image/webp",
                        sizeBytes = downloadedThumbBytes.size.toLong(),
                    ),
                )
                thumbnailAssetId = assetId

                if (saveAsImageObject) {
                    val imageObjId = "media_$assetId"
                    createdImageObjectId = imageObjId
                    val imageObj = PkmObject(
                        id = imageObjId,
                        typeId = DefaultTypes.IMAGE.id,
                        title = coverTitle.toTextSpan(),
                        icon = ObjectIcon(emoji = "🖼️"),
                        properties = mapOf(
                            "asset_id" to PropertyValue.RichText(assetId.toTextSpan()),
                            "file_name" to PropertyValue.RichText(coverFileName.toTextSpan()),
                            "mime" to PropertyValue.RichText("image/webp".toTextSpan()),
                            "size" to PropertyValue.Number(downloadedThumbBytes.size.toDouble()),
                            "source_url" to PropertyValue.Url(incomingShare.url),
                        ),
                    )
                    repository.saveObject(imageObj)
                }
            }

            val newId = UUID.randomUUID().toString()
            val props = buildMap<String, PropertyValue> {
                put("url", PropertyValue.Url(incomingShare.url))
                if (siteName.isNotBlank()) {
                    put("site_name", PropertyValue.RichText(siteName.toTextSpan()))
                }
                put("reviewed", PropertyValue.Checkbox(isReviewed))
                put("is_bookmark", PropertyValue.Checkbox(isBookmark))
                if (createdImageObjectId != null) {
                    put("cover_image", PropertyValue.RichText(createdImageObjectId.toTextSpan()))
                }
            }

            val bookmarkBlock = Block.Bookmark(
                id = UUID.randomUUID().toString(),
                url = incomingShare.url,
                title = previewData?.title.orEmpty().ifBlank { finalTitle },
                description = previewData?.description.orEmpty(),
                domain = siteName,
                thumbnailUrl = previewData?.imageUrl,
                faviconUrl = previewData?.faviconUrl,
                targetObjectId = newId,
            )

            val contentBlocks = buildList {
                add(bookmarkBlock)
                if (createdImageObjectId != null) {
                    add(
                        Block.ObjectEmbed(
                            id = UUID.randomUUID().toString(),
                            targetObjectId = createdImageObjectId,
                            viewMode = "card",
                        ),
                    )
                }
            }

            val newObj = PkmObject(
                id = newId,
                typeId = DefaultTypes.WEBLINK.id,
                title = finalTitle.toTextSpan(),
                icon = ObjectIcon(emoji = "🌐"),
                cover = thumbnailAssetId?.let { CoverSpec(assetId = it) },
                properties = props,
                blocks = contentBlocks,
            )
            repository.saveObject(newObj)
            newObj
        }

        is IncomingShare.Image -> {
            createNewImageObjectFromUri(
                context = context,
                repository = repository,
                uri = incomingShare.uri,
                customTitle = title,
            )
        }

        is IncomingShare.MultipleImages -> {
            // Save first as primary, or save each
            var firstObj: PkmObject? = null
            for (uri in incomingShare.uris) {
                val obj = createNewImageObjectFromUri(
                    context = context,
                    repository = repository,
                    uri = uri,
                    customTitle = if (firstObj == null) title else null,
                )
                if (firstObj == null) firstObj = obj
            }
            firstObj
        }

        is IncomingShare.Pdf -> {
            createNewPdfObjectFromUri(
                context = context,
                repository = repository,
                uri = incomingShare.uri,
                customTitle = title,
            )
        }

        is IncomingShare.Audio -> {
            createNewAudioObjectFromUri(
                context = context,
                repository = repository,
                uri = incomingShare.uri,
                customTitle = title,
            )
        }

        is IncomingShare.Text -> {
            val newId = UUID.randomUUID().toString()
            val newObj = PkmObject(
                id = newId,
                typeId = DefaultTypes.NOTE.id,
                title = title.ifBlank { "Note" }.toTextSpan(),
                icon = ObjectIcon(emoji = "📝"),
                blocks = listOf(
                    Block.Paragraph(
                        id = UUID.randomUUID().toString(),
                        spans = incomingShare.text.toTextSpan(),
                    ),
                ),
            )
            repository.saveObject(newObj)
            newObj
        }

        IncomingShare.Unsupported -> null
    }
}
