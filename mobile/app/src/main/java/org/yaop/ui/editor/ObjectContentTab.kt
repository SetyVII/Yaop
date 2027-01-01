package org.yaop.ui.editor

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.YaopApp
import org.yaop.R
import org.yaop.core.model.AssetMeta
import org.yaop.core.model.Block
import org.yaop.core.model.PkmObject
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.ObjectType
import org.yaop.core.model.PropertyDefinition
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.toPlainText
import org.yaop.core.model.toTextSpan
import org.yaop.core.repository.PkmRepository
import org.yaop.ui.common.TypeBadge
import org.yaop.ui.common.extractAudioDurationSeconds
import org.yaop.ui.common.extractImageMime
import org.yaop.ui.common.extractImageSize
import org.yaop.ui.common.formatAudioMimeShort
import org.yaop.ui.common.formatFileSize
import org.yaop.ui.common.resolveAudioAssetId
import org.yaop.ui.common.resolveImageAssetId
import org.yaop.ui.editor.WebLinkHeroCard
import org.yaop.ui.theme.AppColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ObjectContentTab(
    obj: PkmObject,
    currentType: ObjectType?,
    propertyDefs: List<PropertyDefinition> = emptyList(),
    propertiesExpanded: Boolean = false,
    onToggleProperties: () -> Unit = {},
    onPropertyChange: (String, PropertyValue) -> Unit = { _, _ -> },
    onAddCustomProperty: (PropertyDefinition) -> Unit = {},
    objectAssets: List<AssetMeta> = emptyList(),
    repository: PkmRepository,
    toolbarController: EditorToolbarController,
    onTitleChange: (String) -> Unit,
    onSummaryChange: (String) -> Unit,
    onBlocksChange: (List<Block>) -> Unit,
    onNavigateToObject: (String) -> Unit,
    onSelectObjectType: (String) -> Unit,
) {
    var focusFirstBlockRequests by remember { mutableIntStateOf(0) }
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    val canonicalType = obj.typeId
    val isImageObject = canonicalType == "image" || currentType?.id == "image" || obj.typeId == "type_image"
    val isAudioObject = canonicalType == "audio" || currentType?.id == "audio" || obj.typeId == "type_audio"
    val isWebLinkObject = canonicalType == "web" || currentType?.id == "web" || obj.typeId == "type_weblink"
    val assetId = resolveImageAssetId(obj, objectAssets)
    val audioAssetId = resolveAudioAssetId(obj, objectAssets)
    val imageBitmap = if (!assetId.isNullOrBlank()) rememberDecodedImageForPreview(assetId) else null
    var isZoomOpen by remember { mutableStateOf(false) }
    var showReplaceAudioSheet by remember { mutableStateOf(false) }

    val density = LocalDensity.current
    val imeVisible = WindowInsets.imeAnimationTarget.getBottom(density) > 0
    var isTitleFocused by remember { mutableStateOf(false) }
    var isDescriptionFocused by remember { mutableStateOf(false) }

    val isEditorFocused = isTitleFocused || isDescriptionFocused || toolbarController.visible
    val isEditing = imeVisible || isEditorFocused

    val heroState = rememberEditorHeroState(isEditing = isEditing)
    val titleBringIntoViewRequester = remember { BringIntoViewRequester() }
    val descriptionBringIntoViewRequester = remember { BringIntoViewRequester() }

    if (showReplaceAudioSheet) {
        CreateAudioObjectSheet(
            initialTitle = obj.plainTitle,
            showTitleField = false,
            onDismiss = { showReplaceAudioSheet = false },
            onAudioReady = { bytes, durationSeconds, mime, fileName, _ ->
                showReplaceAudioSheet = false
                coroutineScope.launch {
                    val newAssetId = UUID.randomUUID().toString()
                    val resolvedFileName = fileName?.takeIf { it.isNotBlank() } ?: "rec_$newAssetId.m4a"
                    val mediaStore = (context.applicationContext as YaopApp).mediaStore
                    withContext(Dispatchers.IO) {
                        mediaStore.saveMedia(newAssetId, bytes, mime)
                    }
                    repository.saveAsset(
                        AssetMeta(
                            id = newAssetId,
                            objectId = obj.id,
                            mediaObjectId = obj.id,
                            name = resolvedFileName,
                            mimeType = mime,
                            sizeBytes = bytes.size.toLong(),
                            durationSeconds = durationSeconds,
                        ),
                    )
                    val updatedProps = obj.properties.toMutableMap()
                    updatedProps["asset_id"] = PropertyValue.RichText(newAssetId.toTextSpan())
                    updatedProps["file_name"] = PropertyValue.RichText(resolvedFileName.toTextSpan())
                    updatedProps["mime"] = PropertyValue.RichText(mime.toTextSpan())
                    updatedProps["size"] = PropertyValue.Number(bytes.size.toDouble())
                    updatedProps["duration"] = PropertyValue.Number(durationSeconds.toDouble())
                    // User-assigned title always wins
                    val hasCustomTitle = obj.plainTitle.isNotBlank() &&
                        obj.plainTitle != "Untitled" &&
                        obj.plainTitle != "Sin título" &&
                        obj.plainTitle != "Título" &&
                        !obj.plainTitle.startsWith("Audio recording (") &&
                        !obj.plainTitle.startsWith("Grabación de audio (")
                    val updatedTitle = if (hasCustomTitle) obj.title else resolvedFileName.toTextSpan()
                    repository.saveObject(obj.copy(properties = updatedProps, title = updatedTitle))
                }
            },
        )
    }

    val imagePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia(),
    ) { uri ->
        if (uri != null) {
            coroutineScope.launch {
                val bytes = withContext(Dispatchers.IO) {
                    runCatching {
                        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                    }.getOrNull()
                }
                if (bytes != null) {
                    val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                    val newAssetId = UUID.randomUUID().toString()
                    val fileName = uri.lastPathSegment ?: newAssetId
                    val mediaStore = (context.applicationContext as YaopApp).mediaStore
                    withContext(Dispatchers.IO) {
                        mediaStore.saveMedia(newAssetId, bytes, mime)
                    }
                    repository.saveAsset(
                        AssetMeta(
                            id = newAssetId,
                            objectId = obj.id,
                            mediaObjectId = obj.id,
                            name = fileName,
                            mimeType = mime,
                            sizeBytes = bytes.size.toLong(),
                        ),
                    )
                    val updatedProps = obj.properties.toMutableMap()
                    updatedProps["asset_id"] = PropertyValue.RichText(newAssetId.toTextSpan())
                    updatedProps["file_name"] = PropertyValue.RichText(fileName.toTextSpan())
                    updatedProps["mime"] = PropertyValue.RichText(mime.toTextSpan())
                    updatedProps["size"] = PropertyValue.Number(bytes.size.toDouble())
                    // User-assigned title always wins
                    val hasCustomTitle = obj.plainTitle.isNotBlank() &&
                        obj.plainTitle != "Untitled" &&
                        obj.plainTitle != "Título" &&
                        !obj.plainTitle.matches(Regex("""^\d+$"""))
                    val updatedTitle = if (hasCustomTitle) obj.title else fileName.toTextSpan()
                    repository.saveObject(obj.copy(properties = updatedProps, title = updatedTitle))
                }
            }
        }
    }

    if (isZoomOpen && !assetId.isNullOrBlank()) {
        FullScreenImagePreviewDialog(
            assetId = assetId,
            caption = obj.plainTitle,
            onDismiss = { isZoomOpen = false },
        )
    }

    val rawTitle = remember(obj.title) { obj.title.joinToString("") { (it as? InlineSpan.Text)?.text.orEmpty() } }
    var titleText by remember(obj.id) { mutableStateOf(rawTitle) }
    val showDescription = obj.summary.isNotEmpty()
    var summaryText by remember(obj.id) { mutableStateOf(obj.plainSummary) }
    val titleFocusRequester = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    var didCheckInitialFocus by remember(obj.id) { mutableStateOf(false) }

    LaunchedEffect(rawTitle) {
        if (!isTitleFocused && rawTitle != titleText) {
            titleText = rawTitle
        }
    }

    LaunchedEffect(obj.plainSummary) {
        if (!isDescriptionFocused && obj.plainSummary != summaryText) {
            summaryText = obj.plainSummary
        }
    }

    // Auto-focus title only when opening a brand-new empty object
    LaunchedEffect(obj.id) {
        if (!didCheckInitialFocus) {
            didCheckInitialFocus = true
            val isNewEmptyObject = rawTitle.isBlank() &&
                (obj.blocks.isEmpty() || (obj.blocks.size == 1 && BlockOperations.extractPlainText(obj.blocks.first()).isBlank()))
            if (isNewEmptyObject) {
                runCatching { titleFocusRequester.requestFocus() }
            }
        }
    }

    BlockListEditor(
        blocks = obj.blocks,
        focusFirstBlockRequests = focusFirstBlockRequests,
        onBlocksChange = onBlocksChange,
        repository = repository,
        onNavigateToObject = onNavigateToObject,
        onSelectObjectType = onSelectObjectType,
        ownerObjectId = obj.id,
        modifier = Modifier.fillMaxSize(),
        useLazyLayout = true,
        contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 48.dp),
        headerContent = {
            if (canonicalType == "habit") {
                org.yaop.ui.habits.HabitDetailPanel(habit = obj, repository = repository)
                Spacer(modifier = Modifier.height(14.dp))
            }

            // Hero Image preview placed at the very top EXCLUSIVELY for Image objects
            // Adheres to EditorCoverPolicy: automatically collapses during editing to preserve focus
            if (isImageObject) {
                CollapsibleImageHero(
                    heroState = heroState,
                    imageBitmap = imageBitmap,
                    assetId = assetId,
                    title = obj.plainTitle,
                    obj = obj,
                    onZoom = { isZoomOpen = true },
                    onReplace = {
                        imagePickerLauncher.launch(
                            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                        )
                    },
                )
                Spacer(modifier = Modifier.height(14.dp))
            }

            // Hero Audio Player placed at the very top EXCLUSIVELY for Audio objects
            if (isAudioObject) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(AppColors.Surface, RoundedCornerShape(16.dp))
                        .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(16.dp)),
                ) {
                    if (!audioAssetId.isNullOrBlank()) {
                        val audioDuration = extractAudioDurationSeconds(obj)
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            AudioPlayerRow(
                                assetId = audioAssetId,
                                fallbackDurationSeconds = audioDuration,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                val mimeShort = formatAudioMimeShort(extractImageMime(obj)) ?: "M4A"
                                val fileSize = formatFileSize(extractImageSize(obj))
                                val metaText = listOfNotNull(
                                    formatDurationSeconds(audioDuration),
                                    mimeShort,
                                    fileSize,
                                ).joinToString(" • ")

                                Text(
                                    text = metaText,
                                    fontSize = 11.sp,
                                    color = AppColors.TextTertiary,
                                    maxLines = 1,
                                )

                                Text(
                                    text = stringResource(R.string.audio_replace),
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AppColors.Accent,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable { showReplaceAudioSheet = true }
                                        .padding(horizontal = 6.dp, vertical = 2.dp),
                                )
                            }
                        }
                    } else {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { showReplaceAudioSheet = true }
                                .padding(vertical = 32.dp, horizontal = 20.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(50.dp)
                                    .clip(CircleShape)
                                    .background(AppColors.AccentSubtle),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Mic,
                                    contentDescription = null,
                                    tint = AppColors.Accent,
                                    modifier = Modifier.size(24.dp),
                                )
                            }
                            Text(
                                text = stringResource(R.string.audio_tap_to_record_or_upload),
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Medium,
                                color = AppColors.TextPrimary,
                            )
                            Text(
                                text = stringResource(R.string.audio_add_first),
                                fontSize = 12.sp,
                                color = AppColors.Accent,
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))
            }

            // Hero WebLink preview placed at the very top EXCLUSIVELY for WebLink objects
            if (isWebLinkObject) {
                WebLinkHeroCard(
                    obj = obj,
                    onObjectUpdated = { updated ->
                        coroutineScope.launch {
                            repository.saveObject(updated)
                        }
                    },
                )
                Spacer(modifier = Modifier.height(14.dp))
            }

            // Notes/Books/Tasks/etc. only render cover if explicitly set, never image, audio, or weblink objects
            // Adheres to EditorCoverPolicy: automatically collapses to compact 36dp strip during editing
            if (!isImageObject && !isAudioObject && !isWebLinkObject && obj.cover != null) {
                val coverAssetId = obj.cover.assetId.takeIf { !it.startsWith("cover_") }
                CollapsibleCoverHero(
                    heroState = heroState,
                    coverAssetId = coverAssetId,
                )
                Spacer(modifier = Modifier.height(12.dp))
            }

            if (currentType != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TypeBadge(type = currentType)
                }
                Spacer(modifier = Modifier.height(10.dp))
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!obj.icon?.emoji.isNullOrBlank()) {
                    // Icon tile: translucent surface, rounded corners; title beside it.
                    Box(
                        modifier = Modifier
                            .size(52.dp)
                            .clip(RoundedCornerShape(18.dp))
                            .background(AppColors.Surface, RoundedCornerShape(18.dp)),
                        contentAlignment = Alignment.Center,
                    ) { Text(text = obj.icon.emoji, fontSize = 28.sp) }
                    Spacer(modifier = Modifier.width(12.dp))
                }

                BasicTextField(
                    value = titleText,
                    onValueChange = { next ->
                        if (next.contains('\n')) {
                            val cleaned = next.replace("\n", "")
                            titleText = cleaned
                            onTitleChange(cleaned)
                            // Enter in the title starts writing the body (not the next control,
                            // which was the tags button).
                            focusFirstBlockRequests++
                        } else {
                            titleText = next
                            onTitleChange(next)
                        }
                    },
                    textStyle = TextStyle(
                        fontFamily = org.yaop.ui.theme.AppFonts.InterTight,
                        fontSize = 26.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary,
                        letterSpacing = (-0.4).sp,
                    ),
                    cursorBrush = SolidColor(AppColors.Accent),
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(titleFocusRequester)
                        .bringIntoViewRequester(titleBringIntoViewRequester)
                        .onFocusChanged { focusState ->
                            isTitleFocused = focusState.isFocused
                            if (focusState.isFocused) {
                                coroutineScope.launch {
                                    delay(120L)
                                    runCatching { titleBringIntoViewRequester.bringIntoView() }
                                }
                            }
                        },
                    decorationBox = { inner ->
                        if (titleText.isEmpty()) {
                            Text(
                                text = stringResource(R.string.title_placeholder),
                                fontFamily = org.yaop.ui.theme.AppFonts.InterTight,
                                fontSize = 26.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AppColors.TextTertiary,
                                letterSpacing = (-0.5).sp,
                            )
                        }
                        inner()
                    },
                )
            }

            if (showDescription) {
                Spacer(modifier = Modifier.height(8.dp))
                BasicTextField(
                    value = summaryText,
                    onValueChange = {
                        summaryText = it
                        onSummaryChange(it)
                        coroutineScope.launch {
                            runCatching { descriptionBringIntoViewRequester.bringIntoView() }
                        }
                    },
                    textStyle = TextStyle(
                        fontSize = 15.sp,
                        color = AppColors.TextSecondary,
                    ),
                    cursorBrush = SolidColor(AppColors.Accent),
                    modifier = Modifier
                        .fillMaxWidth()
                        .bringIntoViewRequester(descriptionBringIntoViewRequester)
                        .onFocusChanged { focusState ->
                            isDescriptionFocused = focusState.isFocused
                            if (focusState.isFocused) {
                                coroutineScope.launch {
                                    delay(120L)
                                    runCatching { descriptionBringIntoViewRequester.bringIntoView() }
                                }
                            }
                        },
                    decorationBox = { inner ->
                        if (summaryText.isEmpty()) {
                            Text(
                                text = stringResource(R.string.description_placeholder),
                                fontSize = 15.sp,
                                color = AppColors.TextTertiary,
                            )
                        }
                        inner()
                    },
                )
            }

            val visiblePropertyDefs = remember(propertyDefs) {
                propertyDefs.filter { it.id != "tags" && it.id != "blocks" }
            }
            if (visiblePropertyDefs.isNotEmpty()) {
                Spacer(modifier = Modifier.height(10.dp))
                val summaryParts = remember(visiblePropertyDefs, obj.properties) {
                    val parts = mutableListOf<String>()
                    for (def in visiblePropertyDefs) {
                        if (parts.size >= 2) break
                        val v = obj.properties[def.id] ?: obj.properties["prop_${def.id}"] ?: continue
                        val label = when (v) {
                            is PropertyValue.Select -> v.selectedOptionId?.let { id ->
                                def.options.find { it.id == id }?.label ?: id
                            }.orEmpty()
                            is PropertyValue.Checkbox -> if (v.checked) "✓ ${def.name}" else ""
                            is PropertyValue.DateRange -> v.startDate.take(10)
                            is PropertyValue.RichText -> v.spans.toPlainText().trim().take(20)
                            is PropertyValue.Number -> v.value?.let { num ->
                                if (num % 1.0 == 0.0) num.toLong().toString() else num.toString()
                            }.orEmpty()
                            is PropertyValue.Url -> v.url.removePrefix("https://").removePrefix("http://").take(20)
                            is PropertyValue.MultiSelect -> v.selectedOptionIds.firstOrNull()?.let { id ->
                                def.options.find { it.id == id }?.label ?: id
                            }.orEmpty()
                            else -> ""
                        }
                        if (label.isNotBlank()) parts.add(label)
                    }
                    parts
                }
                val countLabel = if (visiblePropertyDefs.size == 1) {
                    stringResource(R.string.properties_summary_one)
                } else {
                    stringResource(R.string.properties_summary_count, visiblePropertyDefs.size)
                }
                val pillText = buildString {
                    if (summaryParts.isNotEmpty()) {
                        append(summaryParts.joinToString(" · "))
                        append(" · ")
                    }
                    append(countLabel)
                    append(if (propertiesExpanded) " ▴" else " ▾")
                }

                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(50))
                        .background(AppColors.Surface, RoundedCornerShape(50))
                        .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(50))
                        .clickable(onClick = onToggleProperties)
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = pillText,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = AppColors.TextSecondary,
                        maxLines = 1,
                    )
                }

                if (propertiesExpanded) {
                    Spacer(modifier = Modifier.height(8.dp))
                    PropertiesSection(
                        propertyDefs = visiblePropertyDefs,
                        properties = obj.properties,
                        onPropertyChange = onPropertyChange,
                        onAddCustomProperty = onAddCustomProperty,
                    )
                }
            }

            Spacer(modifier = Modifier.height(14.dp))
        },
    )
}
