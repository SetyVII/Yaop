package org.yaop.ui.editor

import org.yaop.ui.common.ImagePrivacy
import org.yaop.ui.common.ImageSurface
import org.yaop.ui.common.PrivacyScope
import org.yaop.ui.common.LocalImageSurface
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.FormatListBulleted
import androidx.compose.material.icons.automirrored.filled.Notes
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.YaopApp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.CanonicalTypeIds
import org.yaop.core.model.CoverSpec
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectIcon
import org.yaop.core.model.ObjectType
import org.yaop.core.model.SchemaOps
import org.yaop.core.model.toTextSpan
import org.yaop.core.repository.PkmRepository
import org.yaop.ui.common.localizedName
import org.yaop.ui.common.resolveAudioAssetId
import org.yaop.ui.common.resolveImageAssetId
import org.yaop.ui.theme.AppColors
import org.yaop.ui.whiteboard.WhiteboardScreen
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

enum class ObjectDetailTab {
    CONTENT,
    PROPERTIES,
    REFERENCES,
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ObjectDetailScreen(
    objectId: String,
    repository: PkmRepository,
    onBack: () -> Unit,
    onNavigateToObject: (String) -> Unit,
) {
    val coroutineScope = rememberCoroutineScope()
    val objState by repository.observeObject(objectId).collectAsState(initial = repository.getCachedObject(objectId))
    val allTypes by repository.getAllTypes().collectAsState(initial = repository.getCachedTypes())
    val allActiveObjects by repository.getAllActiveObjects().collectAsState(initial = repository.getCachedAllActiveObjects())
    val backlinks by repository.getBacklinks(objectId).collectAsState(initial = emptyList())
    val objectAssets by repository.getAssetsForObject(objectId).collectAsState(initial = emptyList())

    var activeTab by remember { mutableStateOf(ObjectDetailTab.CONTENT) }
    var propertiesExpanded by remember(objectId) { mutableStateOf(false) }
    var showBottomSheet by remember { mutableStateOf(value = false) }
    var undoStack by remember { mutableStateOf<List<List<Block>>>(emptyList()) }
    var redoStack by remember { mutableStateOf<List<List<Block>>>(emptyList()) }

    fun handleExitObject() {
        val currentObj = objState
        if (currentObj != null) {
            val isOrphanImage = (currentObj.typeId == "image" || currentObj.typeId == "type_image") &&
                resolveImageAssetId(currentObj, objectAssets).isNullOrBlank()
            val isOrphanAudio = (currentObj.typeId == "audio" || currentObj.typeId == "type_audio") &&
                resolveAudioAssetId(currentObj, objectAssets).isNullOrBlank()
            if (isOrphanImage || isOrphanAudio) {
                coroutineScope.launch {
                    repository.hardDelete(currentObj.id)
                }
            }
        }
        onBack()
    }

    val toolbarController = rememberEditorToolbarController()
    // "Show images in this note": temporary, forgotten when leaving the note.
    var noteImagesRevealed by remember(objectId) { mutableStateOf(false) }

    CompositionLocalProvider(
        LocalEditorToolbarController provides toolbarController,
        LocalImageSurface provides ImageSurface(inObject = true, noteRevealed = noteImagesRevealed),
    ) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(org.yaop.ui.theme.AppBackgroundBrush.Background),
    ) {
        val obj = objState
        if (obj == null) {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(28.dp),
                    color = AppColors.Accent,
                    strokeWidth = 2.5.dp,
                )
            }
        } else {
            val currentType: ObjectType? = allTypes.find { type -> type.id == obj.typeId }

            val combinedPropertyDefs = remember(currentType, obj.customPropertyDefs) {
                val base = currentType?.defaultProperties.orEmpty()
                val custom = obj.customPropertyDefs
                (base + custom).distinctBy { it.id }
            }

            val outgoingObjects = remember(obj, allActiveObjects) {
                val outgoingObjectIds = extractOutgoingObjectIds(obj, allActiveObjects)
                allActiveObjects.filter { it.id in outgoingObjectIds }
            }
            val connectionsCount = backlinks.size + outgoingObjects.size

            val attachmentBlocks = remember(obj.blocks) {
                obj.blocks.filter { it is Block.Image || it is Block.Audio || it is Block.Pdf }
            }

            var pendingSaveJob by remember(objectId) { mutableStateOf<Job?>(null) }
            // Non-recomposing references so keystrokes in title/summary/blocks never trigger
            // full-screen recomposition AND remembered callbacks never capture a stale Room snapshot.
            val latestObjRef = remember(objectId) { arrayOf(obj) }
            latestObjRef[0] = obj
            val latestUnsavedObjectRef = remember(objectId) { arrayOf<PkmObject?>(null) }

            // Sync external metadata changes (properties, icon, cover, pin) from Room into latestUnsavedObjectRef
            // without ever reverting title/summary/blocks back to a stale snapshot while typing.
            LaunchedEffect(obj) {
                val unsaved = latestUnsavedObjectRef[0]
                if (unsaved != null) {
                    if (pendingSaveJob?.isActive != true &&
                        obj.blocks == unsaved.blocks &&
                        obj.title == unsaved.title &&
                        obj.summary == unsaved.summary
                    ) {
                        latestUnsavedObjectRef[0] = null
                    } else {
                        latestUnsavedObjectRef[0] = unsaved.copy(
                            typeId = obj.typeId,
                            icon = obj.icon,
                            cover = obj.cover,
                            properties = obj.properties,
                            customPropertyDefs = obj.customPropertyDefs,
                            isPinned = obj.isPinned,
                        )
                    }
                }
            }

            // Saves run on the application scope: leaving the screen cancels `coroutineScope`, and a
            // rename typed less than the debounce before navigating away would be lost.
            val appScope = (LocalContext.current.applicationContext as YaopApp).applicationScope
            fun flushUnsavedNow() {
                if (pendingSaveJob?.isActive == true) {
                    pendingSaveJob?.cancel()
                    pendingSaveJob = null
                    latestUnsavedObjectRef[0]?.let { unsaved ->
                        appScope.launch {
                            repository.saveObject(unsaved)
                        }
                    }
                }
            }

            // Type change follows spec/schema.md: pending edits saved first, then the repository's
            // changeObjectType (refuses fixed types, keeps properties that don't fit as loose).
            fun changeTypeTo(newTypeId: String) {
                val unsaved = latestUnsavedObjectRef[0]
                latestUnsavedObjectRef[0] = null
                pendingSaveJob?.cancel()
                pendingSaveJob = null
                appScope.launch {
                    unsaved?.let { repository.saveObject(it) }
                    repository.changeObjectType(objectId, newTypeId)
                }
            }

            DisposableEffect(objectId) {
                repository.activeEditingObjectId = objectId
                onDispose {
                    if (repository.activeEditingObjectId == objectId) {
                        repository.activeEditingObjectId = null
                    }
                    flushUnsavedNow()
                }
            }

            fun scheduleDebouncedSave(updatedObj: PkmObject) {
                latestUnsavedObjectRef[0] = updatedObj
                pendingSaveJob?.cancel()
                pendingSaveJob = appScope.launch {
                    delay(1500L)
                    repository.saveObject(updatedObj)
                }
            }

            val isWhiteboard = obj.typeId == CanonicalTypeIds.WHITEBOARD

            if (isWhiteboard && activeTab == ObjectDetailTab.CONTENT) {
                WhiteboardScreen(
                    objectId = objectId,
                    repository = repository,
                    onBack = { handleExitObject() },
                    onNavigateToObject = onNavigateToObject,
                    activeTab = activeTab,
                    onTabSelected = { activeTab = it },
                    onOpenOptions = { showBottomSheet = true },
                )
            } else {
                val density = LocalDensity.current
                val imeVisible = WindowInsets.imeAnimationTarget.getBottom(density) > 0
                val focusManager = LocalFocusManager.current
                val keyboardController = LocalSoftwareKeyboardController.current

                val isToolbarVisible = toolbarController.visible &&
                    (imeVisible || toolbarController.forceVisibleWithoutIme || toolbarController.panelType != EditorKeyboardPanelType.NONE)
                val isEditing = imeVisible || toolbarController.visible

                val toolbarHeight = when {
                    !isToolbarVisible -> 0.dp
                    toolbarController.panelType != EditorKeyboardPanelType.NONE -> 48.dp + toolbarController.lastImeHeightDp
                    toolbarController.dynamicRowContent != null -> 92.dp
                    else -> 52.dp
                }

                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .statusBarsPadding()
                        .imePadding()
                        .padding(bottom = toolbarHeight),
                ) {
                    ObjectDetailTopBar(
                        activeTab = activeTab,
                        connectionsCount = connectionsCount,
                        onTabSelected = {
                            flushUnsavedNow()
                            activeTab = it
                        },
                        onBack = {
                            flushUnsavedNow()
                            handleExitObject()
                        },
                        onOpenOptions = {
                            flushUnsavedNow()
                            showBottomSheet = true
                        },
                        isEditing = isEditing,
                        onDoneEditing = {
                            flushUnsavedNow()
                            focusManager.clearFocus(force = true)
                            keyboardController?.hide()
                            toolbarController.endEditing()
                        },
                        currentType = currentType,
                        allTypes = allTypes,
                        onSelectObjectType = ::changeTypeTo,
                    )

                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth(),
                    ) {
                        val displayObj = latestUnsavedObjectRef[0] ?: obj
                        when (activeTab) {
                            ObjectDetailTab.CONTENT -> {
                                ObjectContentTab(
                                    obj = displayObj,
                                    currentType = currentType,
                                    propertyDefs = combinedPropertyDefs,
                                    propertiesExpanded = propertiesExpanded,
                                    onToggleProperties = { propertiesExpanded = !propertiesExpanded },
                                    onPropertyChange = { propId, newValue ->
                                        coroutineScope.launch {
                                            val base = latestUnsavedObjectRef[0] ?: latestObjRef[0]
                                            val newProps = base.properties.toMutableMap()
                                            newProps[propId] = newValue
                                            repository.saveObject(base.copy(properties = newProps))
                                        }
                                    },
                                    onAddCustomProperty = { newDef ->
                                        coroutineScope.launch { repository.addPropertyToType(obj.typeId, newDef) }
                                    },
                                    objectAssets = objectAssets,
                                    repository = repository,
                                    toolbarController = toolbarController,
                                    onTitleChange = { newTitle ->
                                        val base = latestUnsavedObjectRef[0] ?: latestObjRef[0]
                                        scheduleDebouncedSave(base.copy(title = newTitle.toTextSpan()))
                                    },
                                    onSummaryChange = { newSummary ->
                                        val base = latestUnsavedObjectRef[0] ?: latestObjRef[0]
                                        scheduleDebouncedSave(base.copy(summary = newSummary.toTextSpan()))
                                    },
                                    onBlocksChange = { newBlocks ->
                                        val base = latestUnsavedObjectRef[0] ?: latestObjRef[0]
                                        scheduleDebouncedSave(base.copy(blocks = newBlocks))
                                    },
                                    onNavigateToObject = onNavigateToObject,
                                    onSelectObjectType = ::changeTypeTo,
                                )
                            }

                            ObjectDetailTab.PROPERTIES -> {
                                ObjectPropertiesTab(
                                    obj = displayObj,
                                    currentType = currentType,
                                    propertyDefs = combinedPropertyDefs,
                                    onPropertyChange = { propId, newValue ->
                                        coroutineScope.launch {
                                            val base = latestUnsavedObjectRef[0] ?: latestObjRef[0]
                                            val newProps = base.properties.toMutableMap()
                                            newProps[propId] = newValue
                                            repository.saveObject(base.copy(properties = newProps))
                                        }
                                    },
                                    onAddCustomProperty = { newDef ->
                                        // Properties belong to the type (spec/types.md), not to one object.
                                        coroutineScope.launch { repository.addPropertyToType(obj.typeId, newDef) }
                                    },
                                )
                            }

                            ObjectDetailTab.REFERENCES -> {
                                ObjectReferencesTab(
                                    outgoingObjects = outgoingObjects,
                                    backlinks = backlinks,
                                    attachmentBlocks = attachmentBlocks,
                                    objectAssets = objectAssets,
                                    allActiveObjects = allActiveObjects,
                                    allTypes = allTypes,
                                    onNavigateToObject = onNavigateToObject,
                                )
                            }
                        }
                    }
                }

                // Contextual editing toolbar pinned above the software keyboard. The object type
                // selector lives in the top bar while editing, so the old duplicate type bar
                // (which fought with the IME and caused flicker) is no longer rendered here.
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth(),
                ) {
                    EditorToolbarRail(
                        controller = toolbarController,
                    )
                }
            }
        }

        BackHandler {
            handleExitObject()
        }

        val currentObj = objState
        if (showBottomSheet && currentObj != null) {
            val currentType: ObjectType? = allTypes.find { type -> type.id == currentObj.typeId }
            val combinedDefs = remember(currentType, currentObj.customPropertyDefs) {
                val base = currentType?.defaultProperties.orEmpty()
                val custom = currentObj.customPropertyDefs
                (base + custom).distinctBy { it.id }
            }

            EditorBottomSheet(
                onDismissRequest = { showBottomSheet = false },
                showDescription = currentObj.summary.isNotEmpty(),
                onToggleDescription = { enabled ->
                    if (!enabled && currentObj.summary.isNotEmpty()) {
                        coroutineScope.launch {
                            repository.saveObject(currentObj.copy(summary = emptyList()))
                        }
                    } else if (enabled && currentObj.summary.isEmpty()) {
                        coroutineScope.launch {
                            repository.saveObject(currentObj.copy(summary = "".toTextSpan()))
                        }
                    }
                },
                currentEmoji = currentObj.icon?.emoji,
                onSelectEmoji = { emoji ->
                    coroutineScope.launch {
                        repository.saveObject(currentObj.copy(icon = ObjectIcon(emoji = emoji)))
                    }
                },
                hasCover = currentObj.cover != null,
                canHaveCover = currentObj.typeId != "image" &&
                    currentObj.typeId != "type_image" &&
                    currentObj.typeId != "audio" &&
                    currentObj.typeId != "type_audio",
                onToggleCover = {
                    coroutineScope.launch {
                        val newCover = if (currentObj.cover == null) CoverSpec(assetId = "cover_gradient") else null
                        repository.saveObject(currentObj.copy(cover = newCover))
                    }
                },
                propertiesCount = combinedDefs.size,
                onOpenProperties = {
                    activeTab = ObjectDetailTab.CONTENT
                    propertiesExpanded = true
                },
                canUndo = undoStack.isNotEmpty(),
                canRedo = redoStack.isNotEmpty(),
                onUndo = {
                    if (undoStack.isNotEmpty()) {
                        val prev = undoStack.last()
                        undoStack = undoStack.dropLast(1)
                        redoStack = redoStack + listOf(currentObj.blocks)
                        coroutineScope.launch {
                            repository.saveObject(currentObj.copy(blocks = prev))
                        }
                    }
                },
                onRedo = {
                    if (redoStack.isNotEmpty()) {
                        val next = redoStack.last()
                        redoStack = redoStack.dropLast(1)
                        undoStack = undoStack + listOf(currentObj.blocks)
                        coroutineScope.launch {
                            repository.saveObject(currentObj.copy(blocks = next))
                        }
                    }
                },
                isPinned = currentObj.isPinned,
                onTogglePin = {
                    coroutineScope.launch {
                        repository.saveObject(currentObj.copy(isPinned = !currentObj.isPinned))
                    }
                },
                onMoveToTrash = {
                    coroutineScope.launch {
                        repository.moveToTrash(currentObj.id)
                        onBack()
                    }
                },
                noteImagesRevealed = noteImagesRevealed,
                onToggleNoteImages = if (ImagePrivacy.isPrivate && ImagePrivacy.scope == PrivacyScope.ALL) {
                    { noteImagesRevealed = !noteImagesRevealed }
                } else {
                    null
                },
            )
        }
    }
    }
}

@Composable
private fun ObjectDetailTopBar(
    activeTab: ObjectDetailTab,
    connectionsCount: Int = 0,
    onTabSelected: (ObjectDetailTab) -> Unit,
    onBack: () -> Unit,
    onOpenOptions: () -> Unit,
    isEditing: Boolean = false,
    onDoneEditing: (() -> Unit)? = null,
    currentType: ObjectType? = null,
    allTypes: List<ObjectType> = emptyList(),
    onSelectObjectType: ((String) -> Unit)? = null,
) {
    var showTypeDropdown by remember { mutableStateOf(false) }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(42.dp)
                .clip(CircleShape)
                .background(AppColors.Surface, CircleShape)
                .clickable(onClick = onBack),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = stringResource(R.string.back),
                tint = AppColors.TextPrimary,
                modifier = Modifier.size(20.dp),
            )
        }

        // Kept while the menu is open: tapping the chip hides the keyboard, which ends editing and
        // would otherwise remove the menu right after it opened.
        if ((isEditing || showTypeDropdown) && currentType != null) {
            val canonicalId = currentType.id
            val targetTypes = allTypes.filter { it.id != currentType.id && !SchemaOps.isFixedType(it.id) }
            val canChangeType = onSelectObjectType != null && !SchemaOps.isFixedType(currentType.id) && targetTypes.isNotEmpty()
            val typeEmoji = when (canonicalId) {
                DefaultTypes.NOTE.id -> "📝"
                DefaultTypes.TASK.id -> "✅"
                DefaultTypes.DAILY.id -> "📅"
                DefaultTypes.BOOK.id -> "📚"
                DefaultTypes.PERSON.id -> "👤"
                DefaultTypes.PROJECT.id -> "🔨"
                DefaultTypes.WEBLINK.id -> "🔖"
                CanonicalTypeIds.WHITEBOARD -> "🎨"
                "image" -> "🖼️"
                "audio" -> "🎙️"
                "pdf" -> "📄"
                else -> "📄"
            }

            Box {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(20.dp))
                        .background(AppColors.Surface, RoundedCornerShape(20.dp))
                        .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(20.dp))
                        .clickable(enabled = canChangeType) { showTypeDropdown = true }
                        .padding(horizontal = 14.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(text = typeEmoji, fontSize = 13.sp)
                    Text(
                        text = currentType.localizedName(),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AppColors.TextPrimary,
                    )
                    if (canChangeType) {
                        Text(text = "▾", fontSize = 11.sp, color = AppColors.TextSecondary)
                    }
                }

                DropdownMenu(
                    expanded = showTypeDropdown,
                    onDismissRequest = { showTypeDropdown = false },
                    modifier = Modifier.background(AppColors.SurfaceElevated),
                ) {
                    targetTypes.forEach { type ->
                        DropdownMenuItem(
                            text = {
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    val emoji = when (type.id) {
                                        DefaultTypes.NOTE.id -> "📝"
                                        DefaultTypes.TASK.id -> "✅"
                                        DefaultTypes.DAILY.id -> "📅"
                                        DefaultTypes.BOOK.id -> "📚"
                                        DefaultTypes.PERSON.id -> "👤"
                                        DefaultTypes.PROJECT.id -> "🔨"
                                        DefaultTypes.WEBLINK.id -> "🔖"
                                        CanonicalTypeIds.WHITEBOARD -> "🎨"
                                        "image" -> "🖼️"
                                        "audio" -> "🎙️"
                                        "pdf" -> "📄"
                                        else -> "📄"
                                    }
                                    Text(text = emoji, fontSize = 14.sp)
                                    Text(text = type.localizedName(), color = AppColors.TextPrimary)
                                }
                            },
                            onClick = {
                                showTypeDropdown = false
                                onSelectObjectType?.invoke(type.id)
                            },
                        )
                    }
                }
            }
        } else {
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(24.dp))
                    .background(AppColors.Surface, RoundedCornerShape(24.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(24.dp))
                    .padding(3.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ObjectPillTab(
                    title = stringResource(R.string.tab_content),
                    icon = Icons.AutoMirrored.Filled.Notes,
                    isSelected = activeTab == ObjectDetailTab.CONTENT || activeTab == ObjectDetailTab.PROPERTIES,
                    onClick = { onTabSelected(ObjectDetailTab.CONTENT) },
                )
                ObjectPillTab(
                    title = if (connectionsCount > 0) {
                        stringResource(R.string.tab_connections_count, connectionsCount)
                    } else {
                        stringResource(R.string.tab_connections)
                    },
                    icon = Icons.Default.Link,
                    isSelected = activeTab == ObjectDetailTab.REFERENCES,
                    onClick = { onTabSelected(ObjectDetailTab.REFERENCES) },
                )
            }
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(42.dp)
                    .clip(CircleShape)
                    .background(AppColors.Surface, CircleShape)
                    .clickable(onClick = onOpenOptions),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.Default.MoreHoriz,
                    contentDescription = stringResource(R.string.options),
                    tint = AppColors.TextPrimary,
                    modifier = Modifier.size(20.dp),
                )
            }

            if (isEditing && onDoneEditing != null) {
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(CircleShape)
                        .background(AppColors.Accent, CircleShape)
                        .clickable(onClick = onDoneEditing),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Default.Check,
                        contentDescription = stringResource(R.string.action_done),
                        tint = Color.White,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun ObjectPillTab(
    title: String,
    icon: ImageVector,
    isSelected: Boolean,
    onClick: () -> Unit,
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .background(
                color = if (isSelected) AppColors.Selection else Color.Transparent,
                shape = RoundedCornerShape(20.dp),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = if (isSelected) AppColors.TextPrimary else AppColors.TextSecondary,
                modifier = Modifier.size(14.dp),
            )
            Spacer(modifier = Modifier.width(4.dp))
            Text(
                text = title,
                fontSize = 12.sp,
                fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                color = if (isSelected) AppColors.TextPrimary else AppColors.TextSecondary,
                maxLines = 1,
                softWrap = false,
            )
        }
    }
}
