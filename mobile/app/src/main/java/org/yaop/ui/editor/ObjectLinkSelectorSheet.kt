package org.yaop.ui.editor

import org.yaop.ui.common.privacyImage
import android.net.Uri
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AlternateEmail
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectType
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.toPlainText
import org.yaop.ui.common.TypeBadge
import org.yaop.ui.common.extractAudioDurationSeconds
import org.yaop.ui.common.extractImageMime
import org.yaop.ui.common.extractImageSize
import org.yaop.ui.common.formatFileSize
import org.yaop.ui.common.formatMimeShort
import org.yaop.ui.common.rememberDecodedThumbnail
import org.yaop.ui.common.resolveAudioAssetId
import org.yaop.ui.common.resolveImageAssetId
import org.yaop.ui.common.resolvePdfAssetId
import org.yaop.ui.spaces.CreateObjectDialog
import org.yaop.ui.theme.AppColors

/**
 * Pattern E: Half-height Universal Object & Link Selector Sheet (`skipPartiallyExpanded = false`).
 * Supports `@tipo/nombre` syntax, multi-field search (title, filename, `#tags`),
 * a 2-column visual gallery grid with full-screen zoom for Images, inline Play/Pause preview for Audios,
 * and first-page thumbnails for PDFs.
 */
@Composable
fun UniversalObjectLinkSelectorSheet(
    objects: List<PkmObject>,
    allTypes: List<ObjectType>,
    onDismiss: () -> Unit,
    onSelectObject: (PkmObject) -> Unit,
    onSelectUrl: ((String) -> Unit)? = null,
    initialQuery: String = "",
    initialTypeId: String? = null,
    isLinkMode: Boolean = false,
    onCreateNew: ((typeId: String, title: String, emoji: String) -> Unit)? = null,
) {
    val localizedAliases = rememberLocalizedTypeAliases()
    val initialParsed = remember(initialQuery, allTypes, localizedAliases) {
        parseMentionQuery(initialQuery, allTypes, localizedAliases)
    }
    var query by remember {
        mutableStateOf(
            if (initialParsed.hasTypeSlash && initialParsed.resolvedType != null) {
                initialParsed.nameQuery
            } else {
                initialQuery
            },
        )
    }
    var selectedFilterId by remember {
        mutableStateOf<String?>(initialTypeId ?: initialParsed.resolvedType?.id)
    } // null = All, "__links__" = Web links, else typeId
    var showCreateDialog by remember { mutableStateOf(false) }
    var zoomPreviewImageObj by remember { mutableStateOf<PkmObject?>(null) }

    val untitledLabel = stringResource(R.string.untitled_object)
    val filterAllLabel = stringResource(R.string.selector_filter_all)
    val filterLinksLabel = stringResource(R.string.selector_filter_links)

    val allTags = remember(objects) {
        objects.filter { it.typeId == DefaultTypes.TAG.id }
    }

    val parsedLive = remember(query, allTypes, localizedAliases) {
        parseMentionQuery(query, allTypes, localizedAliases)
    }
    val effectiveFilterId = if (parsedLive.hasTypeSlash && parsedLive.resolvedType != null) {
        parsedLive.resolvedType.id
    } else {
        selectedFilterId
    }
    val effectiveNameQuery = if (parsedLive.hasTypeSlash && parsedLive.resolvedType != null) {
        parsedLive.nameQuery
    } else {
        parsedLive.rawQuery
    }

    // Full-screen zoom dialog when inspecting an image from the selector before inserting
    zoomPreviewImageObj?.let { imgObj ->
        val assetId = resolveImageAssetId(imgObj)
        if (!assetId.isNullOrBlank()) {
            FullScreenImagePreviewDialog(
                assetId = assetId,
                caption = imgObj.plainTitle.ifBlank { untitledLabel },
                onDismiss = { zoomPreviewImageObj = null },
            )
        } else {
            zoomPreviewImageObj = null
        }
    }

    if (showCreateDialog) {
        CreateObjectDialog(
            types = allTypes,
            initialTypeId = effectiveFilterId?.takeIf { it != "__links__" } ?: DefaultTypes.NOTE.id,
            initialTitle = effectiveNameQuery,
            onDismiss = { showCreateDialog = false },
            onCreate = { typeId, title, emoji ->
                showCreateDialog = false
                onCreateNew?.invoke(typeId, title, emoji)
            },
        )
    }

    val normalizedUrlCandidate = remember(effectiveNameQuery) {
        val candidate = effectiveNameQuery.trim()
        when {
            candidate.startsWith("https://", ignoreCase = true) ||
                candidate.startsWith("http://", ignoreCase = true) -> candidate
            candidate.contains('.') && !candidate.contains(' ') && candidate.length >= 4 -> "https://$candidate"
            else -> null
        }
    }

    // Collect web bookmark entries from objects (either Bookmark objects or objects containing Block.Bookmark)
    val linkEntries = remember(objects) {
        buildList {
            objects.forEach { obj ->
                val urlProp = (obj.properties["url"] ?: obj.properties["prop_url"])
                val propUrlText = when (urlProp) {
                    is PropertyValue.RichText -> urlProp.spans.toPlainText()
                    is PropertyValue.Url -> urlProp.url
                    else -> null
                }
                if (!propUrlText.isNullOrBlank()) {
                    add(Triple(obj.plainTitle.ifBlank { propUrlText }, propUrlText, obj))
                }
                obj.blocks.filterIsInstance<Block.Bookmark>().forEach { bm ->
                    if (bm.url.isNotBlank()) {
                        add(Triple(bm.title.ifBlank { bm.url }, bm.url, obj))
                    }
                }
            }
        }.distinctBy { it.second }
    }

    val filteredObjects = remember(effectiveNameQuery, objects, effectiveFilterId, allTags) {
        if (effectiveFilterId == "__links__") {
            emptyList()
        } else {
            val targetCanon = effectiveFilterId?.let { it }
            objects
                .distinctBy { it.id }
                .filter { obj ->
                    val objCanon = obj.typeId
                    (targetCanon == null || objCanon == targetCanon || obj.typeId == effectiveFilterId) &&
                        matchesObjectMentionQuery(obj, effectiveNameQuery, allTags)
                }
                .sortedByDescending { it.updatedAt }
                .take(60)
        }
    }

    val filteredLinks = remember(effectiveNameQuery, linkEntries, effectiveFilterId) {
        if (effectiveFilterId != null && effectiveFilterId != "__links__") {
            emptyList()
        } else {
            linkEntries.filter { (title, url, _) ->
                effectiveNameQuery.isBlank() ||
                    title.contains(effectiveNameQuery, ignoreCase = true) ||
                    url.contains(effectiveNameQuery, ignoreCase = true)
            }.take(25)
        }
    }

    val activeTypeObj = remember(effectiveFilterId, allTypes) {
        allTypes.find { it.id == effectiveFilterId || it.id == effectiveFilterId }
    }
    val isImageGalleryMode = remember(effectiveFilterId) {
        effectiveFilterId != null && effectiveFilterId == DefaultTypes.IMAGE.id
    }

    UniversalEditorBottomSheet(
        onDismiss = onDismiss,
        searchQuery = query,
        onSearchQueryChange = { next ->
            val parsedNext = parseMentionQuery(next, allTypes, localizedAliases)
            if (parsedNext.hasTypeSlash && parsedNext.resolvedType != null) {
                selectedFilterId = parsedNext.resolvedType.id
                query = parsedNext.nameQuery
            } else {
                query = next
            }
        },
        searchPlaceholder = when {
            isLinkMode -> stringResource(R.string.placeholder_url_input)
            activeTypeObj != null -> stringResource(R.string.selector_search_by_type_placeholder, activeTypeObj.name)
            else -> stringResource(R.string.search_objects_placeholder)
        },
        headerTitle = stringResource(R.string.selector_links_and_objects_title),
        headerActionLabel = if (onCreateNew != null) stringResource(R.string.new_object_action) else null,
        onHeaderActionClick = if (onCreateNew != null) ({ showCreateDialog = true }) else null,
        badgeLabel = when {
            isLinkMode -> stringResource(R.string.action_link)
            activeTypeObj != null -> activeTypeObj.name
            else -> stringResource(R.string.objects_badge)
        },
        badgeIcon = if (isLinkMode) Icons.Default.Link else Icons.Default.AlternateEmail,
        skipPartiallyExpanded = false,
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            // Filter chips row
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                ToolbarChip(
                    label = filterAllLabel,
                    isActive = effectiveFilterId == null,
                    onClick = {
                        selectedFilterId = null
                        if (parsedLive.hasTypeSlash) query = parsedLive.nameQuery
                    },
                )
                if (onSelectUrl != null || linkEntries.isNotEmpty()) {
                    ToolbarChip(
                        label = filterLinksLabel,
                        leadingEmoji = "🌐",
                        isActive = effectiveFilterId == "__links__",
                        onClick = {
                            selectedFilterId = "__links__"
                            if (parsedLive.hasTypeSlash) query = parsedLive.nameQuery
                        },
                    )
                }
                allTypes.forEach { type ->
                    val isCurrentType = effectiveFilterId == type.id ||
                        (effectiveFilterId != null && effectiveFilterId == type.id)
                    ToolbarChip(
                        label = type.name,
                        leadingEmoji = type.icon.emoji ?: "📄",
                        isActive = isCurrentType,
                        onClick = {
                            selectedFilterId = if (isCurrentType) null else type.id
                            if (parsedLive.hasTypeSlash) query = parsedLive.nameQuery
                        },
                    )
                }
            }

            Spacer(modifier = Modifier.height(6.dp))

            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 390.dp)
                    .padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                // Direct URL action row when query looks like a URL
                if (normalizedUrlCandidate != null && onSelectUrl != null) {
                    item(key = "direct-url-option") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(AppColors.Accent.copy(alpha = 0.14f), RoundedCornerShape(10.dp))
                                .border(1.dp, AppColors.Accent.copy(alpha = 0.55f), RoundedCornerShape(10.dp))
                                .clickable { onSelectUrl(normalizedUrlCandidate) }
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                imageVector = Icons.Default.Language,
                                contentDescription = null,
                                tint = AppColors.Accent,
                                modifier = Modifier.size(20.dp),
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Text(
                                text = stringResource(R.string.action_use_url, normalizedUrlCandidate),
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AppColors.Accent,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Spacer(modifier = Modifier.height(4.dp))
                    }
                }

                // Saved Web Links section
                if (filteredLinks.isNotEmpty() && onSelectUrl != null) {
                    items(filteredLinks, key = { "link-" + it.second }) { (title, url, sourceObj) ->
                        val domain = runCatching { Uri.parse(url).host }.getOrNull().orEmpty().ifBlank { url }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onSelectUrl(url) }
                                .padding(vertical = 8.dp, horizontal = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = AppColors.Surface,
                                modifier = Modifier.size(36.dp),
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Default.Language,
                                        contentDescription = null,
                                        tint = AppColors.Accent,
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = title,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = AppColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = "$domain · ${sourceObj.plainTitle.ifBlank { untitledLabel }}",
                                    fontSize = 11.sp,
                                    color = AppColors.TextTertiary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        HorizontalDivider(color = AppColors.BorderSubtle)
                    }
                }

                // Objects section
                if (filteredObjects.isEmpty() && filteredLinks.isEmpty() && normalizedUrlCandidate == null) {
                    item {
                        Text(
                            text = stringResource(R.string.no_objects_found),
                            color = AppColors.TextTertiary,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(vertical = 12.dp),
                        )
                    }
                } else if (isImageGalleryMode) {
                    // 2-column Visual Thumbnail Grid when filtering by Image
                    val rows = filteredObjects.chunked(2)
                    items(rows, key = { pair -> "img-row-" + pair.first().id }) { pair ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 2.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            pair.forEach { imgObj ->
                                SelectorImageGridCard(
                                    obj = imgObj,
                                    allTags = allTags,
                                    untitledLabel = untitledLabel,
                                    onSelect = { onSelectObject(imgObj) },
                                    onZoom = { zoomPreviewImageObj = imgObj },
                                    modifier = Modifier.weight(1f),
                                )
                            }
                            if (pair.size == 1) {
                                Spacer(modifier = Modifier.weight(1f))
                            }
                        }
                    }
                } else {
                    items(filteredObjects, key = { "obj-" + it.id }) { obj ->
                        RichSelectorObjectRow(
                            obj = obj,
                            allTypes = allTypes,
                            allTags = allTags,
                            untitledLabel = untitledLabel,
                            onSelect = onSelectObject,
                            onZoomImage = { zoomPreviewImageObj = it },
                        )
                        HorizontalDivider(color = AppColors.BorderSubtle)
                    }
                }
            }
        }
    }
}

/**
 * Visual grid card for selecting an Image object in [UniversalObjectLinkSelectorSheet].
 * Displays the decoded image thumbnail, format/size badge, tags, and a quick zoom button.
 */
@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
private fun SelectorImageGridCard(
    obj: PkmObject,
    allTags: List<PkmObject>,
    untitledLabel: String,
    onSelect: () -> Unit,
    onZoom: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val assetId = resolveImageAssetId(obj)
    val thumbnail = if (!assetId.isNullOrBlank()) {
        rememberDecodedThumbnail(assetId, targetMaxSidePx = 384)
    } else {
        null
    }
    val tagNames = remember(obj, allTags) { resolveObjectTagNames(obj, allTags) }
    val fileSize = formatFileSize(extractImageSize(obj))
    val mimeShort = formatMimeShort(extractImageMime(obj))
    val is4K = (thumbnail?.originalWidth ?: 0) >= 3800 || (thumbnail?.originalHeight ?: 0) >= 2100

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(AppColors.Surface, RoundedCornerShape(12.dp))
            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
            .combinedClickable(
                onClick = onSelect,
                onLongClick = onZoom,
            ),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1.25f)
                .background(AppColors.SurfaceElevated),
            contentAlignment = Alignment.Center,
        ) {
            if (thumbnail != null) {
                Image(
                    bitmap = thumbnail.bitmap.asImageBitmap(),
                    contentDescription = obj.plainTitle.ifBlank { untitledLabel },
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize().privacyImage(),
                )
            } else {
                Icon(
                    imageVector = Icons.Default.Image,
                    contentDescription = null,
                    tint = AppColors.TextTertiary,
                    modifier = Modifier.size(30.dp),
                )
            }

            // Top badges + Zoom button
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter)
                    .padding(6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val badgeText = when {
                    is4K -> stringResource(R.string.image_format_resolution_4k)
                    !mimeShort.isNullOrBlank() -> mimeShort
                    else -> null
                }
                if (badgeText != null) {
                    Text(
                        text = badgeText,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (is4K) AppColors.Warning else Color.White,
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(Color.Black.copy(alpha = 0.68f))
                            .padding(horizontal = 5.dp, vertical = 2.dp),
                    )
                } else {
                    Spacer(modifier = Modifier.width(1.dp))
                }

                if (thumbnail != null) {
                    Box(
                        modifier = Modifier
                            .size(26.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.65f), CircleShape)
                            .clickable(onClick = onZoom),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Default.Search,
                            contentDescription = stringResource(R.string.selector_zoom_image),
                            tint = Color.White,
                            modifier = Modifier.size(14.dp),
                        )
                    }
                }
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 9.dp, vertical = 7.dp),
        ) {
            Text(
                text = obj.plainTitle.ifBlank { untitledLabel },
                fontSize = 12.5.sp,
                fontWeight = FontWeight.SemiBold,
                color = AppColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val metaText = buildList {
                if (thumbnail != null) add("${thumbnail.originalWidth}×${thumbnail.originalHeight}")
                if (!fileSize.isNullOrBlank()) add(fileSize)
            }.joinToString(" · ")
            if (metaText.isNotEmpty()) {
                Text(
                    text = metaText,
                    fontSize = 10.sp,
                    color = AppColors.TextTertiary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (tagNames.isNotEmpty()) {
                Spacer(modifier = Modifier.height(3.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    tagNames.take(2).forEach { tag ->
                        Text(
                            text = "#$tag",
                            fontSize = 10.sp,
                            color = AppColors.Accent,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
private fun RichSelectorObjectRow(
    obj: PkmObject,
    allTypes: List<ObjectType>,
    allTags: List<PkmObject>,
    untitledLabel: String,
    onSelect: (PkmObject) -> Unit,
    onZoomImage: ((PkmObject) -> Unit)? = null,
) {
    val canonicalType = obj.typeId
    val objType = allTypes.find { it.id == obj.typeId || it.id == canonicalType }
    val tagNames = remember(obj, allTags) { resolveObjectTagNames(obj, allTags) }

    // 1. Specialized Audio Row with Inline Play/Pause Preview Player
    if (canonicalType == DefaultTypes.AUDIO.id) {
        val audioAssetId = resolveAudioAssetId(obj)
        val durationSec = extractAudioDurationSeconds(obj).coerceAtLeast(1)
        val fileSize = formatFileSize(extractImageSize(obj))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(AppColors.Surface.copy(alpha = 0.65f), RoundedCornerShape(12.dp))
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
                .clickable { onSelect(obj) }
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = AppColors.SurfaceElevated,
                    modifier = Modifier.size(34.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text(text = "🎙️", fontSize = 16.sp)
                    }
                }
                Spacer(Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = obj.plainTitle.ifBlank { untitledLabel },
                        color = AppColors.TextPrimary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val metaParts = buildList {
                        add(formatDurationSeconds(durationSec))
                        if (!fileSize.isNullOrBlank()) add(fileSize)
                        if (tagNames.isNotEmpty()) add(tagNames.take(2).joinToString(" ") { "#$it" })
                    }
                    Text(
                        text = metaParts.joinToString(" · "),
                        color = AppColors.TextTertiary,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (objType != null) {
                    Spacer(Modifier.width(8.dp))
                    TypeBadge(type = objType)
                }
            }
            if (!audioAssetId.isNullOrBlank()) {
                AudioPlayerRow(
                    assetId = audioAssetId,
                    fallbackDurationSeconds = durationSec,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        return
    }

    // 2. Specialized Image Row with Decoded Thumbnail + Zoom Action
    if (canonicalType == DefaultTypes.IMAGE.id) {
        val imageAssetId = resolveImageAssetId(obj)
        val thumbnail = if (!imageAssetId.isNullOrBlank()) {
            rememberDecodedThumbnail(imageAssetId, targetMaxSidePx = 192)
        } else {
            null
        }
        val fileSize = formatFileSize(extractImageSize(obj))
        val mimeShort = formatMimeShort(extractImageMime(obj))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .combinedClickable(
                    onClick = { onSelect(obj) },
                    onLongClick = { onZoomImage?.invoke(obj) },
                )
                .padding(vertical = 8.dp, horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(50.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(AppColors.Surface, RoundedCornerShape(8.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(8.dp))
                    .then(
                        if (thumbnail != null && onZoomImage != null) {
                            Modifier.clickable { onZoomImage(obj) }
                        } else {
                            Modifier
                        },
                    ),
                contentAlignment = Alignment.Center,
            ) {
                if (thumbnail != null) {
                    Image(
                        bitmap = thumbnail.bitmap.asImageBitmap(),
                        contentDescription = obj.plainTitle.ifBlank { untitledLabel },
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize().privacyImage(),
                    )
                } else {
                    Text(text = "🖼️", fontSize = 18.sp)
                }
            }
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = obj.plainTitle.ifBlank { untitledLabel },
                    color = AppColors.TextPrimary,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                val metaParts = buildList {
                    if (thumbnail != null) add("${thumbnail.originalWidth}×${thumbnail.originalHeight}")
                    if (!mimeShort.isNullOrBlank()) add(mimeShort)
                    if (!fileSize.isNullOrBlank()) add(fileSize)
                    if (tagNames.isNotEmpty()) add(tagNames.take(3).joinToString(" ") { "#$it" })
                }
                if (metaParts.isNotEmpty()) {
                    Text(
                        text = metaParts.joinToString(" · "),
                        color = AppColors.TextTertiary,
                        fontSize = 11.5.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (objType != null) {
                Spacer(Modifier.width(8.dp))
                TypeBadge(type = objType)
            }
        }
        return
    }

    // 3. Specialized PDF Row with First-Page Thumbnail + Page Count
    if (canonicalType == DefaultTypes.PDF.id) {
        val pdfAssetId = resolvePdfAssetId(obj)
        val pdfPreview = if (!pdfAssetId.isNullOrBlank()) rememberPdfFirstPage(pdfAssetId) else null
        val fileSize = formatFileSize(extractImageSize(obj))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .clickable { onSelect(obj) }
                .padding(vertical = 8.dp, horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(width = 42.dp, height = 52.dp)
                    .clip(RoundedCornerShape(7.dp))
                    .background(AppColors.Surface, RoundedCornerShape(7.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(7.dp)),
                contentAlignment = Alignment.Center,
            ) {
                if (pdfPreview != null) {
                    Image(
                        bitmap = pdfPreview.first.asImageBitmap(),
                        contentDescription = obj.plainTitle.ifBlank { untitledLabel },
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize().privacyImage(),
                    )
                } else {
                    Text(text = "📄", fontSize = 18.sp)
                }
            }
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = obj.plainTitle.ifBlank { untitledLabel },
                    color = AppColors.TextPrimary,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                val pagesLabel = pdfPreview?.second?.let { stringResource(R.string.media_pdf_pages, it) }
                val metaParts = buildList {
                    if (!pagesLabel.isNullOrBlank()) add(pagesLabel)
                    if (!fileSize.isNullOrBlank()) add(fileSize)
                    if (tagNames.isNotEmpty()) add(tagNames.take(2).joinToString(" ") { "#$it" })
                }
                if (metaParts.isNotEmpty()) {
                    Text(
                        text = metaParts.joinToString(" · "),
                        color = AppColors.TextTertiary,
                        fontSize = 11.5.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (objType != null) {
                Spacer(Modifier.width(8.dp))
                TypeBadge(type = objType)
            }
        }
        return
    }

    // 4. General / Text / WebLink / Book / Task Objects (with cover thumbnail if available)
    val coverAssetId = obj.cover?.assetId
    val coverThumb = if (!coverAssetId.isNullOrBlank()) {
        rememberDecodedThumbnail(coverAssetId, targetMaxSidePx = 128)
    } else {
        null
    }
    val snippet = remember(obj, tagNames) {
        val textSnippet = obj.plainSummary.takeIf { it.isNotBlank() }
            ?: obj.blocks.firstNotNullOfOrNull { b ->
                BlockOperations.extractPlainText(b).trim().takeIf { it.isNotBlank() }
            }.orEmpty()
        val tagsSuffix = if (tagNames.isNotEmpty()) {
            tagNames.take(2).joinToString(" ") { "#$it" }
        } else {
            ""
        }
        listOf(textSnippet, tagsSuffix).filter { it.isNotBlank() }.joinToString(" · ")
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .clickable { onSelect(obj) }
            .padding(vertical = 8.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Surface(
            shape = RoundedCornerShape(8.dp),
            color = AppColors.Surface,
            modifier = Modifier.size(38.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                if (coverThumb != null) {
                    Image(
                        bitmap = coverThumb.bitmap.asImageBitmap(),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize().privacyImage(),
                    )
                } else {
                    val emoji = obj.icon?.emoji ?: objType?.icon?.emoji
                    if (!emoji.isNullOrBlank()) {
                        Text(text = emoji, fontSize = 18.sp)
                    } else {
                        Icon(
                            Icons.Default.AlternateEmail,
                            contentDescription = null,
                            tint = AppColors.Accent,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = obj.plainTitle.ifBlank { untitledLabel },
                color = AppColors.TextPrimary,
                fontSize = 15.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (snippet.isNotBlank()) {
                Text(
                    text = snippet,
                    color = AppColors.TextTertiary,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            } else if (objType != null) {
                Text(
                    text = objType.name,
                    color = AppColors.TextTertiary,
                    fontSize = 11.sp,
                )
            }
        }
        if (objType != null) {
            Spacer(Modifier.width(8.dp))
            TypeBadge(type = objType)
        }
    }
}
