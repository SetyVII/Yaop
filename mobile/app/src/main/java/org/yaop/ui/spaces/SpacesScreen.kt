package org.yaop.ui.spaces

import org.yaop.ui.tutorial.TourAnchor
import org.yaop.ui.tutorial.TourSignal
import org.yaop.ui.tutorial.TourState
import org.yaop.ui.tutorial.tourAnchor
import android.content.Context
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridItemSpan
import androidx.compose.foundation.lazy.staggeredgrid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ViewList
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.toColorInt
import org.yaop.R
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectIcon
import org.yaop.core.model.ObjectType
import org.yaop.core.model.toTextSpan
import org.yaop.core.repository.PkmRepository
import org.yaop.ui.common.ObjectCard
import org.yaop.ui.common.createNewAudioObjectFromBytes
import org.yaop.ui.common.createNewImageObjectFromUri
import org.yaop.ui.common.TypeChip
import org.yaop.ui.theme.LineIcons
import org.yaop.ui.common.localizedName
import org.yaop.ui.common.typeTone
import org.yaop.ui.editor.CreateAudioObjectSheet
import org.yaop.ui.editor.CreateWebLinkSheet
import org.yaop.ui.theme.AppColors
import org.yaop.ui.theme.AppMotion
import org.yaop.ui.theme.LocalSharedOrigin
import org.yaop.ui.theme.sharedObjectBounds
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.UUID

enum class ImageViewMode {
    GALLERY,
    LIST,
}

enum class HomeSectionMode {
    SPACE,
    TYPES,
    SETS,
}

@Composable
fun SpacesScreen(
    repository: PkmRepository,
    onNavigateToObject: (String) -> Unit,
    initialFocusSearch: Boolean = false,
    autoFocusSearch: Boolean = false,
    onSearchFocused: () -> Unit = {},
    initialSelectedTypeId: String? = null,
    isActiveTab: Boolean = true,
) {
    val coroutineScope = rememberCoroutineScope()
    val context = LocalContext.current
    val haptic = LocalHapticFeedback.current
    val sharedOrigin = LocalSharedOrigin.current
    val openFromSpaces: (String) -> Unit = { targetId ->
        sharedOrigin.mark("spaces", targetId)
        onNavigateToObject(targetId)
    }
    val uiPrefs = remember(context) { context.getSharedPreferences("yaop_ui_prefs", Context.MODE_PRIVATE) }
    var imageViewMode by remember {
        mutableStateOf(
            runCatching {
                val saved = uiPrefs.getString("image_view_mode", ImageViewMode.GALLERY.name)
                ImageViewMode.valueOf(saved ?: ImageViewMode.GALLERY.name)
            }.getOrDefault(ImageViewMode.GALLERY)
        )
    }

    var sectionMode by remember { mutableStateOf(HomeSectionMode.SPACE) }
    var selectedTypeId by remember { mutableStateOf(initialSelectedTypeId) }
    var showTypeFilters by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var showCreateDialog by remember { mutableStateOf(value = false) }
    var dialogInitialTypeId by remember { mutableStateOf(DefaultTypes.NOTE.id) }

    var pendingImageTitle by remember { mutableStateOf("") }
    var pendingAudioTitle by remember { mutableStateOf("") }
    var pendingWebLinkTitle by remember { mutableStateOf("") }
    var showCreateAudioSheet by remember { mutableStateOf(false) }
    var showCreateWebLinkSheet by remember { mutableStateOf(false) }
    val imagePickerForCreation = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia(),
    ) { uri ->
        showCreateDialog = false
        if (uri != null) {
            coroutineScope.launch {
                val created = createNewImageObjectFromUri(context, repository, uri, pendingImageTitle)
                if (created != null) {
                    onNavigateToObject(created.id)
                }
            }
        }
        pendingImageTitle = ""
    }

    if (showCreateWebLinkSheet) {
        CreateWebLinkSheet(
            initialTitle = pendingWebLinkTitle,
            onDismiss = {
                showCreateWebLinkSheet = false
                pendingWebLinkTitle = ""
            },
            onWebLinkCreated = { created ->
                showCreateWebLinkSheet = false
                pendingWebLinkTitle = ""
                onNavigateToObject(created.id)
            },
        )
    }

    if (showCreateAudioSheet) {
        CreateAudioObjectSheet(
            initialTitle = pendingAudioTitle,
            showTitleField = true,
            onDismiss = {
                showCreateAudioSheet = false
                pendingAudioTitle = ""
            },
            onAudioReady = { bytes, durationSeconds, mime, fileName, customTitle ->
                showCreateAudioSheet = false
                val effectiveTitle = customTitle.ifBlank { pendingAudioTitle }
                pendingAudioTitle = ""
                coroutineScope.launch {
                    val created = createNewAudioObjectFromBytes(
                        context = context,
                        repository = repository,
                        bytes = bytes,
                        durationSeconds = durationSeconds,
                        mime = mime,
                        customTitle = effectiveTitle,
                        rawFileName = fileName,
                    )
                    if (created != null) {
                        onNavigateToObject(created.id)
                    }
                }
            },
        )
    }
    val searchFocusRequester = remember { FocusRequester() }
    // Closing the keyboard (back gesture) ends the search edit: no focused field left behind.
    val searchFocusManager = LocalFocusManager.current
    val imeOpen = org.yaop.ui.editor.rememberImeTargetVisible()
    LaunchedEffect(imeOpen) {
        if (!imeOpen) searchFocusManager.clearFocus()
    }

    LaunchedEffect(initialFocusSearch, initialSelectedTypeId, isActiveTab) {
        if (!isActiveTab) return@LaunchedEffect
        if (initialSelectedTypeId != null) {
            sectionMode = HomeSectionMode.SPACE
            selectedTypeId = initialSelectedTypeId
            searchQuery = ""
        } else if (initialFocusSearch) {
            sectionMode = HomeSectionMode.SPACE
            if (autoFocusSearch) {
                // Allow the horizontal tab transition to settle before triggering IME keyboard insets
                delay(AppMotion.FADE_MS.toLong())
                runCatching { searchFocusRequester.requestFocus() }
                onSearchFocused()
            }
        } else {
            searchQuery = ""
        }
    }

    val allTypes by repository.getAllTypes()
        .collectAsState(initial = repository.getCachedTypes().ifEmpty { DefaultTypes.ALL })
    val allActiveObjects by repository.getAllActiveObjects()
        .collectAsState(initial = repository.getCachedAllActiveObjects())
    val trashedObjects by repository.getTrashObjects().collectAsState(initial = emptyList())

    val typeCounts = remember(allActiveObjects) {
        val counts = mutableMapOf<String, Int>()
        for (obj in allActiveObjects) {
            val canonical = obj.typeId
            counts[canonical] = (counts[canonical] ?: 0) + 1
            if (obj.typeId != canonical) {
                counts[obj.typeId] = (counts[obj.typeId] ?: 0) + 1
            }
        }
        counts
    }

    val pinnedObjects = remember(allActiveObjects) {
        allActiveObjects.filter { it.isPinned }
    }

    val primordialOrder = remember { DefaultTypes.PRIMORDIAL.map { type -> type.id } }
    val (primordialTypes, customTypes) = remember(allTypes) {
        val primordial = allTypes.asSequence()
            .filter { t -> primordialOrder.contains(t.id) }
            .sortedBy { primordialOrder.indexOf(it.id) }
            .toList()
        val custom = allTypes.filterNot { t -> primordialOrder.contains(t.id) || t.id == DefaultTypes.SET.id }
        primordial to custom
    }

    // Debounce FTS queries so fast typing does not fire one SQLite search per keystroke.
    val searchedObjects by produceState<List<PkmObject>?>(
        initialValue = null,
        searchQuery,
    ) {
        if (searchQuery.isBlank()) {
            value = null
            return@produceState
        }
        delay(180L)
        repository.search(searchQuery).collect { value = it }
    }

    val objects = remember(searchQuery, selectedTypeId, allActiveObjects, searchedObjects) {
        val typeFilter = selectedTypeId
        // Templates are not content (desktop and web keep them out of lists too).
        when {
            searchQuery.isNotBlank() -> searchedObjects.orEmpty()
            typeFilter != null -> {
                val canonical = typeFilter
                allActiveObjects.filter { it.typeId == canonical }
            }
            else -> allActiveObjects
        }.filterNot { it.isTemplate }
    }

    fun triggerQuickCreateForType(typeId: String) {
        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        val canonical = typeId
        when (canonical) {
            DefaultTypes.IMAGE.id -> {
                pendingImageTitle = ""
                imagePickerForCreation.launch(
                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                )
            }
            DefaultTypes.AUDIO.id -> {
                pendingAudioTitle = ""
                showCreateAudioSheet = true
            }
            DefaultTypes.WEBLINK.id -> {
                pendingWebLinkTitle = ""
                showCreateWebLinkSheet = true
            }
            else -> {
                dialogInitialTypeId = typeId
                showCreateDialog = true
            }
        }
    }

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(org.yaop.ui.theme.AppBackgroundBrush.Background),
    ) {
        val isTablet = maxWidth >= 600.dp
        val horizontalPad = if (isTablet) 24.dp else 16.dp

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = horizontalPad, vertical = 10.dp),
        ) {
            if (initialFocusSearch) {
                // Dedicated Search & Types Tab Mode (Dock Slot 4)
                // Tour: a real search counts once its results have been on screen for a moment.
                LaunchedEffect(searchQuery) {
                    if (searchQuery.trim().length >= 2 && TourState.step?.signal == TourSignal.SEARCH) {
                        kotlinx.coroutines.delay(1500)
                        TourState.onSignal(TourSignal.SEARCH)
                    }
                }
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = {
                        searchQuery = it
                        if (it.isNotBlank()) sectionMode = HomeSectionMode.SPACE
                    },
                    placeholder = {
                        Text(
                            stringResource(R.string.search_spaces_placeholder),
                            fontSize = 13.sp,
                            color = AppColors.TextTertiary,
                        )
                    },
                    leadingIcon = {
                        Icon(
                            Icons.Default.Search,
                            contentDescription = stringResource(R.string.search_action),
                            tint = AppColors.Ice,
                        )
                    },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            IconButton(onClick = { searchQuery = "" }) {
                                Icon(
                                    imageVector = Icons.Default.Close,
                                    contentDescription = stringResource(R.string.action_close),
                                    tint = AppColors.TextSecondary,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                        }
                    },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .tourAnchor(TourAnchor.SEARCH_FIELD)
                        .height(50.dp)
                        .focusRequester(searchFocusRequester),
                    shape = RoundedCornerShape(14.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = AppColors.Surface,
                        unfocusedContainerColor = AppColors.Surface,
                        focusedBorderColor = AppColors.Ice,
                        unfocusedBorderColor = AppColors.BorderSubtle,
                        focusedTextColor = AppColors.TextPrimary,
                        unfocusedTextColor = AppColors.TextPrimary,
                    ),
                )
                Spacer(modifier = Modifier.height(10.dp))
            }

            // Unified Search & Vault mode (dock slot 5) replaces rigid Space | Types | Sets tabs
            if (!initialFocusSearch || sectionMode != HomeSectionMode.SPACE) {
                if (initialFocusSearch) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = "← " + stringResource(R.string.search_action),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextSecondary,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable { sectionMode = HomeSectionMode.SPACE }
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                        )
                    }
                } else {
                    HomeTopBar(
                        sectionMode = sectionMode,
                        onSectionModeChange = { newMode ->
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            sectionMode = newMode
                        },
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                }
            }

            AnimatedContent(
                targetState = if (searchQuery.isNotBlank()) HomeSectionMode.SPACE else sectionMode,
                transitionSpec = {
                    (fadeIn(animationSpec = tween(180)) + expandVertically(animationSpec = tween(180)))
                        .togetherWith(fadeOut(animationSpec = tween(140)))
                },
                label = "HomeSectionTransition",
                modifier = Modifier.fillMaxSize(),
            ) { activeSection ->
                when (activeSection) {
                    HomeSectionMode.SETS -> {
                        SetsView(
                            repository = repository,
                            allTypes = allTypes,
                            onOpenObject = openFromSpaces,
                        )
                    }
                    HomeSectionMode.TYPES -> {
                        TypesCatalogView(
                            primordialTypes = primordialTypes,
                            customTypes = customTypes,
                            typeCounts = typeCounts,
                            isTablet = isTablet,
                            onSelectType = { type ->
                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                selectedTypeId = type.id
                                sectionMode = HomeSectionMode.SPACE
                            },
                            onQuickCreateType = { type ->
                                triggerQuickCreateForType(type.id)
                            },
                            onCreateType = { name, color ->
                                coroutineScope.launch {
                                    repository.saveType(
                                        ObjectType(
                                            id = "custom_" + java.util.UUID.randomUUID().toString().take(8),
                                            name = name,
                                            icon = ObjectIcon(emoji = "🏷️"),
                                            colorHex = color,
                                        ),
                                    )
                                }
                            },
                        )
                    }

                    HomeSectionMode.SPACE -> {
                        val savedSets = remember(allActiveObjects) {
                            allActiveObjects.filter { it.typeId == DefaultTypes.SET.id && !it.isTemplate }
                        }
                        val showUnifiedVaultHome = initialFocusSearch && searchQuery.isBlank() && selectedTypeId == null

                        Column(modifier = Modifier.fillMaxSize()) {
                            // Always-visible 1-row scope chips in unified Search mode
                            if (!initialFocusSearch) {
                                Text(
                                    text = (if (showTypeFilters || selectedTypeId != null) "▾ " else "▸ ") + stringResource(R.string.search_filters),
                                    fontSize = 13.sp,
                                    color = if (selectedTypeId != null) AppColors.Ice else AppColors.TextSecondary,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable { showTypeFilters = !showTypeFilters; if (!showTypeFilters) selectedTypeId = null }
                                        .padding(horizontal = 4.dp, vertical = 6.dp),
                                )
                            }
                            if (initialFocusSearch || showTypeFilters || selectedTypeId != null) LazyRow(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                item {
                                    val isAllSelected = selectedTypeId == null
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(50))
                                            .background(
                                                color = if (isAllSelected) AppColors.Accent else AppColors.Surface,
                                                shape = RoundedCornerShape(50),
                                            )
                                            .border(
                                                width = 1.dp,
                                                color = if (isAllSelected) Color.Transparent else AppColors.BorderSubtle,
                                                shape = RoundedCornerShape(50),
                                            )
                                            .clickable {
                                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                selectedTypeId = null
                                            }
                                            .padding(horizontal = 12.dp, vertical = 6.dp),
                                    ) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                                        ) {
                                            Text(
                                                text = stringResource(R.string.filter_all),
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                color = if (isAllSelected) AppColors.AccentInk else AppColors.TextSecondary,
                                            )
                                            Text(
                                                text = "${allActiveObjects.size}",
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = if (isAllSelected) AppColors.AccentInk.copy(alpha = 0.8f) else AppColors.TextTertiary,
                                            )
                                        }
                                    }
                                }

                                items(primordialTypes, key = { it.id }) { type ->
                                    val canonical = type.id
                                    TypeFilterChip(
                                        type = type,
                                        count = typeCounts[canonical] ?: typeCounts[type.id] ?: 0,
                                        isSelected = selectedTypeId == type.id,
                                        onClick = {
                                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                            selectedTypeId = if (selectedTypeId == type.id) null else type.id
                                        },
                                    )
                                }

                                if (customTypes.isNotEmpty()) {
                                    item {
                                        Box(
                                            modifier = Modifier
                                                .height(18.dp)
                                                .width(1.dp)
                                                .background(AppColors.BorderSubtle),
                                        )
                                    }

                                    items(customTypes, key = { it.id }) { type ->
                                        val canonical = type.id
                                        TypeFilterChip(
                                            type = type,
                                            count = typeCounts[canonical] ?: typeCounts[type.id] ?: 0,
                                            isSelected = selectedTypeId == type.id,
                                            onClick = {
                                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                selectedTypeId = if (selectedTypeId == type.id) null else type.id
                                            },
                                        )
                                    }
                                }

                                item(key = TRASH_FILTER_ID) {
                                    TrashFilterChip(
                                        count = trashedObjects.size,
                                        isSelected = selectedTypeId == TRASH_FILTER_ID,
                                        onClick = {
                                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                            selectedTypeId = if (selectedTypeId == TRASH_FILTER_ID) null else TRASH_FILTER_ID
                                        },
                                    )
                                }
                            }

                            val isImageFiltered = selectedTypeId == DefaultTypes.IMAGE.id || selectedTypeId == "image" || selectedTypeId == "type_image"
                            val isAudioFiltered = selectedTypeId == DefaultTypes.AUDIO.id || selectedTypeId == "audio" || selectedTypeId == "type_audio"

                            Spacer(modifier = Modifier.height(12.dp))

                            if (showUnifiedVaultHome) {
                                val recentItems = remember(allActiveObjects) {
                                    allActiveObjects
                                        .filterNot { it.isTemplate }
                                        .sortedByDescending { it.updatedAt }
                                        .take(5)
                                }
                                val vaultTypes = remember(primordialTypes, customTypes) {
                                    (primordialTypes + customTypes).filter { it.id != DefaultTypes.SET.id }
                                }
                                LazyColumn(
                                    verticalArrangement = Arrangement.spacedBy(10.dp),
                                    contentPadding = PaddingValues(top = 12.dp, bottom = 120.dp),
                                    modifier = Modifier.fillMaxSize(),
                                ) {
                                    if (recentItems.isNotEmpty()) {
                                        item(key = "vault-recent-head", contentType = "section-head") {
                                            Text(
                                                text = stringResource(R.string.search_section_recent).uppercase(),
                                                style = org.yaop.ui.theme.AppLabelStyle,
                                                color = AppColors.TextTertiary,
                                                modifier = Modifier.padding(start = 2.dp, bottom = 2.dp),
                                            )
                                        }
                                        items(recentItems, key = { "recent-${it.id}" }, contentType = { "recent-row" }) { obj ->
                                            val objType = allTypes.find { it.id == obj.typeId }
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .clip(RoundedCornerShape(14.dp))
                                                    .background(AppColors.Surface, RoundedCornerShape(14.dp))
                                                    .clickable { openFromSpaces(obj.id) }
                                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                            ) {
                                                TypeChip(typeId = obj.typeId, size = 28.dp)
                                                Text(
                                                    text = obj.plainTitle.ifBlank { stringResource(R.string.untitled_object) },
                                                    fontSize = 14.sp,
                                                    fontWeight = FontWeight.Medium,
                                                    color = AppColors.TextPrimary,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                    modifier = Modifier.weight(1f),
                                                )
                                                if (objType != null) {
                                                    Text(
                                                        text = objType.localizedName(),
                                                        fontSize = 11.sp,
                                                        color = AppColors.TextTertiary,
                                                        maxLines = 1,
                                                    )
                                                }
                                            }
                                        }
                                    }

                                    item(key = "vault-queries-head", contentType = "section-head") {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(top = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            Text(
                                                text = stringResource(R.string.search_section_queries).uppercase(),
                                                style = org.yaop.ui.theme.AppLabelStyle,
                                                color = AppColors.TextTertiary,
                                            )
                                            Text(
                                                text = stringResource(R.string.search_manage_types).uppercase(),
                                                style = org.yaop.ui.theme.AppLabelStyle,
                                                color = AppColors.TextSecondary,
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .clickable { sectionMode = HomeSectionMode.SETS }
                                                    .padding(horizontal = 6.dp, vertical = 3.dp),
                                            )
                                        }
                                    }
                                    item(key = "vault-queries-strip", contentType = "queries-strip") {
                                        LazyRow(
                                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            items(savedSets, key = { it.id }) { setObj ->
                                                Row(
                                                    modifier = Modifier
                                                        .clip(RoundedCornerShape(14.dp))
                                                        .background(AppColors.Surface, RoundedCornerShape(14.dp))
                                                        .clickable { openFromSpaces(setObj.id) }
                                                        .padding(horizontal = 12.dp, vertical = 10.dp),
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                ) {
                                                    TypeChip(typeId = DefaultTypes.SET.id, size = 24.dp)
                                                    Text(
                                                        text = setObj.plainTitle.ifBlank { stringResource(R.string.home_tab_sets) },
                                                        fontSize = 13.sp,
                                                        fontWeight = FontWeight.Medium,
                                                        color = AppColors.TextPrimary,
                                                        maxLines = 1,
                                                    )
                                                }
                                            }
                                            if (savedSets.isEmpty()) {
                                                item(key = "vault-queries-open") {
                                                    Row(
                                                        modifier = Modifier
                                                            .clip(RoundedCornerShape(14.dp))
                                                            .background(AppColors.Surface, RoundedCornerShape(14.dp))
                                                            .clickable { sectionMode = HomeSectionMode.SETS }
                                                            .padding(horizontal = 12.dp, vertical = 10.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                                    ) {
                                                        Icon(Icons.Default.Add, contentDescription = null, tint = AppColors.TextSecondary, modifier = Modifier.size(16.dp))
                                                        Text(
                                                            text = stringResource(R.string.home_tab_sets),
                                                            fontSize = 13.sp,
                                                            color = AppColors.TextSecondary,
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    item(key = "vault-types-head", contentType = "section-head") {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(top = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            Text(
                                                text = stringResource(R.string.search_section_types).uppercase(),
                                                style = org.yaop.ui.theme.AppLabelStyle,
                                                color = AppColors.TextTertiary,
                                            )
                                            Text(
                                                text = stringResource(R.string.search_manage_types).uppercase(),
                                                style = org.yaop.ui.theme.AppLabelStyle,
                                                color = AppColors.TextSecondary,
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .clickable { sectionMode = HomeSectionMode.TYPES }
                                                    .padding(horizontal = 6.dp, vertical = 3.dp),
                                            )
                                        }
                                    }
                                    val typePairs = vaultTypes.chunked(2)
                                    items(typePairs.size, key = { idx -> "type-row-$idx" }, contentType = { "type-grid-row" }) { idx ->
                                        val pair = typePairs[idx]
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        ) {
                                            for (t in pair) {
                                                val cnt = typeCounts[t.id] ?: 0
                                                Row(
                                                    modifier = Modifier
                                                        .weight(1f)
                                                        .clip(RoundedCornerShape(16.dp))
                                                        .background(AppColors.Surface, RoundedCornerShape(16.dp))
                                                        .clickable {
                                                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                                            selectedTypeId = t.id
                                                        }
                                                        .padding(horizontal = 12.dp, vertical = 12.dp),
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                                ) {
                                                    TypeChip(typeId = t.id, size = 32.dp)
                                                    Column(modifier = Modifier.weight(1f)) {
                                                        Text(
                                                            text = t.localizedName(),
                                                            fontSize = 13.sp,
                                                            fontWeight = FontWeight.Medium,
                                                            color = AppColors.TextPrimary,
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis,
                                                        )
                                                        Text(
                                                            text = "$cnt",
                                                            fontSize = 11.sp,
                                                            color = AppColors.TextTertiary,
                                                        )
                                                    }
                                                }
                                            }
                                            if (pair.size == 1) Spacer(modifier = Modifier.weight(1f))
                                        }
                                    }
                                }
                            } else if (selectedTypeId == TRASH_FILTER_ID) {
                                TrashView(
                                    trashed = trashedObjects,
                                    allTypes = allTypes,
                                    searchQuery = searchQuery,
                                    repository = repository,
                                )
                            } else {

                            // Header of the results: part of the scrolling list, never a fixed band above it.
                            val spaceListHeader: @Composable () -> Unit = {
                                Column(modifier = Modifier.fillMaxWidth()) {
                                    // Pinned Strip (Only when viewing All in Space mode with no search query)
                                    if (selectedTypeId == null && searchQuery.isBlank() && pinnedObjects.isNotEmpty()) {
                                        PinnedObjectsStrip(
                                            pinnedObjects = pinnedObjects,
                                            allTypes = allTypes,
                                            onNavigateToObject = onNavigateToObject,
                                        )
                                        Spacer(modifier = Modifier.height(14.dp))
                                    }

                                    // Contextual Header for Special Media Views (Audio / Image) or General Feed
                                    if (isAudioFiltered && objects.isNotEmpty()) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(bottom = 10.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Text(
                                                text = pluralStringResource(R.plurals.set_n_objects, objects.size, objects.size),
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = AppColors.TextSecondary,
                                            )
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .background(AppColors.AccentSubtle, RoundedCornerShape(8.dp))
                                                    .border(1.dp, AppColors.Accent.copy(alpha = 0.45f), RoundedCornerShape(8.dp))
                                                    .clickable {
                                                        pendingAudioTitle = ""
                                                        showCreateAudioSheet = true
                                                    }
                                                    .padding(horizontal = 10.dp, vertical = 5.dp),
                                                contentAlignment = Alignment.Center,
                                            ) {
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                                ) {
                                                    Icon(
                                                        imageVector = Icons.Default.Add,
                                                        contentDescription = stringResource(R.string.audio_add_first),
                                                        tint = AppColors.Accent,
                                                        modifier = Modifier.size(14.dp),
                                                    )
                                                    Text(
                                                        text = stringResource(R.string.audio_add_first),
                                                        fontSize = 11.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        color = AppColors.Accent,
                                                    )
                                                }
                                            }
                                        }
                                    } else if (isImageFiltered && objects.isNotEmpty()) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(bottom = 10.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Text(
                                                text = stringResource(
                                                    if (imageViewMode == ImageViewMode.GALLERY) R.string.view_mode_gallery else R.string.view_mode_list
                                                ) + " • " + pluralStringResource(R.plurals.set_n_objects, objects.size, objects.size),
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = AppColors.TextSecondary,
                                            )

                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .background(AppColors.AccentSubtle, RoundedCornerShape(8.dp))
                                                    .border(1.dp, AppColors.Accent.copy(alpha = 0.45f), RoundedCornerShape(8.dp))
                                                    .clickable {
                                                        imagePickerForCreation.launch(
                                                            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                                        )
                                                    }
                                                    .padding(horizontal = 10.dp, vertical = 5.dp),
                                                contentAlignment = Alignment.Center,
                                            ) {
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                                ) {
                                                    Icon(
                                                        imageVector = Icons.Default.Add,
                                                        contentDescription = stringResource(R.string.image_add_first),
                                                        tint = AppColors.Accent,
                                                        modifier = Modifier.size(14.dp),
                                                    )
                                                    Text(
                                                        text = stringResource(R.string.image_add_first),
                                                        fontSize = 11.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        color = AppColors.Accent,
                                                    )
                                                }
                                            }
                                        }
                                    } else if (objects.isNotEmpty()) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(bottom = 8.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            val selectedTypeObj = allTypes.find { it.id == selectedTypeId }
                                            Text(
                                                text = selectedTypeObj?.localizedName() ?: stringResource(R.string.home_section_recent),
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = AppColors.TextSecondary,
                                            )
                                            if (selectedTypeObj != null) {
                                                AccentAddPill(
                                                    label = stringResource(R.string.create_object_action, selectedTypeObj.localizedName()),
                                                    onClick = { triggerQuickCreateForType(selectedTypeObj.id) },
                                                )
                                            } else {
                                                Row(
                                                    verticalAlignment = Alignment.CenterVertically,
                                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                                    modifier = Modifier
                                                        .clip(RoundedCornerShape(8.dp))
                                                        .clickable {
                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    val next = if (imageViewMode == ImageViewMode.GALLERY) ImageViewMode.LIST else ImageViewMode.GALLERY
                    imageViewMode = next
                    uiPrefs.edit().putString("image_view_mode", next.name).apply()
                                                        }
                                                        .padding(horizontal = 6.dp, vertical = 4.dp),
                                                ) {
                                                    Icon(
                                                        imageVector = if (imageViewMode == ImageViewMode.GALLERY) LineIcons.Set else Icons.AutoMirrored.Filled.ViewList,
                                                        contentDescription = null,
                                                        tint = AppColors.TextSecondary,
                                                        modifier = Modifier.size(14.dp),
                                                    )
                                                    Text(
                                                        text = stringResource(
                                                            if (imageViewMode == ImageViewMode.GALLERY) R.string.home_view_mosaic else R.string.home_view_list
                                                        ),
                                                        fontSize = 11.sp,
                                                        color = AppColors.TextSecondary,
                                                    )
                                                }
                                            }
                                        }
                                    }

                                }
                            }

                            if (objects.isEmpty()) {
                                spaceListHeader()
                                Box(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .padding(bottom = 60.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        Text(text = "🌱", fontSize = 36.sp)
                                        Spacer(modifier = Modifier.height(10.dp))
                                        Text(
                                            text = if (searchQuery.isNotBlank()) {
                                                stringResource(R.string.no_matches_found)
                                            } else if (isImageFiltered) {
                                                stringResource(R.string.image_empty_gallery)
                                            } else if (isAudioFiltered) {
                                                stringResource(R.string.audio_empty_gallery)
                                            } else {
                                                stringResource(R.string.no_objects_yet)
                                            },
                                            fontSize = 15.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = AppColors.TextSecondary,
                                        )
                                        Spacer(modifier = Modifier.height(4.dp))
                                        Text(
                                            text = stringResource(R.string.tap_to_create_hint),
                                            fontSize = 12.sp,
                                            color = AppColors.TextTertiary,
                                        )

                                        if (isImageFiltered && searchQuery.isBlank()) {
                                            Spacer(modifier = Modifier.height(14.dp))
                                            Button(
                                                onClick = {
                                                    imagePickerForCreation.launch(
                                                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                                                    )
                                                },
                                                shape = RoundedCornerShape(10.dp),
                                                colors = ButtonDefaults.buttonColors(
                                                    containerColor = AppColors.Accent,
                                                    contentColor = AppColors.Background,
                                                ),
                                            ) {
                                                Text(
                                                    text = stringResource(R.string.image_add_first),
                                                    fontSize = 13.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                )
                                            }
                                        } else if (isAudioFiltered && searchQuery.isBlank()) {
                                            Spacer(modifier = Modifier.height(14.dp))
                                            Button(
                                                onClick = {
                                                    pendingAudioTitle = ""
                                                    showCreateAudioSheet = true
                                                },
                                                shape = RoundedCornerShape(10.dp),
                                                colors = ButtonDefaults.buttonColors(
                                                    containerColor = AppColors.Accent,
                                                    contentColor = AppColors.Background,
                                                ),
                                            ) {
                                                Text(
                                                    text = stringResource(R.string.audio_add_first),
                                                    fontSize = 13.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                )
                                            }
                                        } else if (searchQuery.isBlank()) {
                                            val emptyType = allTypes.find { it.id == selectedTypeId }
                                            if (emptyType != null) {
                                                Spacer(modifier = Modifier.height(14.dp))
                                                AccentAddPill(
                                                    label = stringResource(R.string.create_object_action, emptyType.localizedName()),
                                                    onClick = { triggerQuickCreateForType(emptyType.id) },
                                                )
                                            }
                                        }
                                    }
                                }
                            } else if (isImageFiltered && imageViewMode == ImageViewMode.GALLERY) {
                                // Dedicated Staggered Masonry 4K Gallery for Images
                                LazyVerticalStaggeredGrid(
                                    columns = StaggeredGridCells.Adaptive(minSize = if (isTablet) 210.dp else 155.dp),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    verticalItemSpacing = 10.dp,
                                    contentPadding = PaddingValues(bottom = 120.dp),
                                    modifier = Modifier.fillMaxSize(),
                                ) {
                                    // Pinned objects and the section title scroll with the results, as in Tipos.
                                    item(span = StaggeredGridItemSpan.FullLine) { spaceListHeader() }
                                    items(objects, key = { it.id }) { obj ->
                                        val objType = allTypes.find { type -> type.id == obj.typeId }
                                        ImageGalleryCard(
                                            obj = obj,
                                            type = objType,
                                            onClick = { openFromSpaces(obj.id) },
                                            modifier = Modifier
                                                .animateItem()
                                                .sharedObjectBounds("spaces", obj.id, RoundedCornerShape(12.dp)),
                                        )
                                    }
                                }
                            } else if (isImageFiltered && imageViewMode == ImageViewMode.LIST) {
                                if (isTablet) {
                                    LazyVerticalGrid(
                                        columns = GridCells.Adaptive(minSize = 320.dp),
                                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp),
                                        contentPadding = PaddingValues(bottom = 120.dp),
                                        modifier = Modifier.fillMaxSize(),
                                    ) {
                                        // Pinned objects and the section title scroll with the results, as in Tipos.
                                        item(span = { GridItemSpan(maxLineSpan) }) { spaceListHeader() }
                                        items(objects, key = { it.id }) { obj ->
                                            val objType = allTypes.find { type -> type.id == obj.typeId }
                                            ImageListItem(
                                                obj = obj,
                                                type = objType,
                                                onClick = { openFromSpaces(obj.id) },
                                                modifier = Modifier
                                                    .animateItem()
                                                    .sharedObjectBounds("spaces", obj.id, RoundedCornerShape(12.dp)),
                                            )
                                        }
                                    }
                                } else {
                                    LazyColumn(
                                        verticalArrangement = Arrangement.spacedBy(10.dp),
                                        contentPadding = PaddingValues(bottom = 120.dp),
                                        modifier = Modifier.fillMaxSize(),
                                    ) {
                                        // Pinned objects and the section title scroll with the results, as in Tipos.
                                        item { spaceListHeader() }
                                        items(objects, key = { it.id }) { obj ->
                                            val objType = allTypes.find { type -> type.id == obj.typeId }
                                            ImageListItem(
                                                obj = obj,
                                                type = objType,
                                                onClick = { openFromSpaces(obj.id) },
                                                modifier = Modifier
                                                    .animateItem()
                                                    .sharedObjectBounds("spaces", obj.id, RoundedCornerShape(12.dp)),
                                            )
                                        }
                                    }
                                }
                            } else if (imageViewMode == ImageViewMode.GALLERY && !isAudioFiltered) {
                                // Unified Bento / Staggered Mosaic Feed:
                                // Image objects render as visual masonry cards, Audios span full width on phone for waveform playback, and Notes/Bookmarks form an adaptive grid!
                                LazyVerticalStaggeredGrid(
                                    columns = StaggeredGridCells.Adaptive(minSize = if (isTablet) 240.dp else 160.dp),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    verticalItemSpacing = 10.dp,
                                    contentPadding = PaddingValues(bottom = 120.dp),
                                    modifier = Modifier.fillMaxSize(),
                                ) {
                                    // Pinned objects and the section title scroll with the results, as in Tipos.
                                    item(span = StaggeredGridItemSpan.FullLine) { spaceListHeader() }
                                    items(
                                        items = objects,
                                        key = { it.id },
                                        span = { obj ->
                                            val canonical = obj.typeId
                                            if (!isTablet && canonical == DefaultTypes.AUDIO.id) {
                                                StaggeredGridItemSpan.FullLine
                                            } else {
                                                StaggeredGridItemSpan.SingleLane
                                            }
                                        },
                                    ) { obj ->
                                        val objType = allTypes.find { type -> type.id == obj.typeId }
                                        val canonical = obj.typeId
                                        if (canonical == DefaultTypes.IMAGE.id) {
                                            ImageGalleryCard(
                                                obj = obj,
                                                type = objType,
                                                onClick = { openFromSpaces(obj.id) },
                                                modifier = Modifier
                                                    .animateItem()
                                                    .sharedObjectBounds("spaces", obj.id, RoundedCornerShape(12.dp)),
                                            )
                                        } else {
                                            ObjectCard(
                                                obj = obj,
                                                type = objType,
                                                onClick = { openFromSpaces(obj.id) },
                                                modifier = Modifier
                                                    .animateItem()
                                                    .sharedObjectBounds("spaces", obj.id, RoundedCornerShape(12.dp)),
                                            )
                                        }
                                    }
                                }
                            } else {
                                // Clean List Mode (2-column adaptive grid on Tablets, 1-column on Phones)
                                if (isTablet) {
                                    LazyVerticalGrid(
                                        columns = GridCells.Adaptive(minSize = 320.dp),
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp),
                                        contentPadding = PaddingValues(bottom = 120.dp),
                                        modifier = Modifier.fillMaxSize(),
                                    ) {
                                        // Pinned objects and the section title scroll with the results, as in Tipos.
                                        item(span = { GridItemSpan(maxLineSpan) }) { spaceListHeader() }
                                        items(objects, key = { it.id }) { obj ->
                                            val objType = allTypes.find { type -> type.id == obj.typeId }
                                            ObjectCard(
                                                obj = obj,
                                                type = objType,
                                                onClick = { openFromSpaces(obj.id) },
                                                modifier = Modifier
                                                    .animateItem()
                                                    .sharedObjectBounds("spaces", obj.id, RoundedCornerShape(12.dp)),
                                            )
                                        }
                                    }
                                } else {
                                    LazyColumn(
                                        verticalArrangement = Arrangement.spacedBy(10.dp),
                                        contentPadding = PaddingValues(bottom = 120.dp),
                                        modifier = Modifier.fillMaxSize(),
                                    ) {
                                        // Pinned objects and the section title scroll with the results, as in Tipos.
                                        item { spaceListHeader() }
                                        items(objects, key = { it.id }) { obj ->
                                            val objType = allTypes.find { type -> type.id == obj.typeId }
                                            ObjectCard(
                                                obj = obj,
                                                type = objType,
                                                onClick = { openFromSpaces(obj.id) },
                                                modifier = Modifier
                                                    .animateItem()
                                                    .sharedObjectBounds("spaces", obj.id, RoundedCornerShape(12.dp)),
                                            )
                                        }
                                    }
                                }
                            }
                            }
                        }
                    }
                }
            }
        }

        if (showCreateDialog) {
            CreateObjectDialog(
                types = allTypes,
                initialTypeId = selectedTypeId?.takeIf { it != TRASH_FILTER_ID } ?: dialogInitialTypeId,
                onDismiss = { showCreateDialog = false },
            ) { typeId, title, emoji ->
                showCreateDialog = false
                val canonical = typeId
                if (canonical == DefaultTypes.IMAGE.id) {
                    // An image object needs an image: open the photo picker directly
                    pendingImageTitle = title
                    imagePickerForCreation.launch(
                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                    )
                } else if (canonical == DefaultTypes.AUDIO.id) {
                    // An audio object needs audio: open the recorder / picker sheet directly
                    pendingAudioTitle = title
                    showCreateAudioSheet = true
                } else if (canonical == DefaultTypes.WEBLINK.id) {
                    // A web link needs a link: open the web link sheet directly
                    pendingWebLinkTitle = title
                    showCreateWebLinkSheet = true
                } else {
                    coroutineScope.launch {
                        val newId = UUID.randomUUID().toString()
                        // A whiteboard keeps its elements as `wb:` properties (spec/whiteboard.md), no canvas block.
                        val initialBlocks = emptyList<org.yaop.core.model.Block>()
                        val newObj = PkmObject(
                            id = newId,
                            typeId = typeId,
                            title = title.toTextSpan(),
                            icon = ObjectIcon(emoji = emoji),
                            blocks = initialBlocks,
                        )
                        repository.saveObject(newObj)
                        onNavigateToObject(newId)
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeTopBar(
    sectionMode: HomeSectionMode,
    onSectionModeChange: (HomeSectionMode) -> Unit,
) {
    // One header for the three views: the same segmented control, nothing that appears or
    // disappears when switching (the view toggle lives in the Recent section's own title row).
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(AppColors.SurfaceElevated, RoundedCornerShape(20.dp))
            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(20.dp))
            .padding(3.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for ((mode, label) in listOf(
            HomeSectionMode.SPACE to R.string.home_tab_space,
            HomeSectionMode.TYPES to R.string.home_tab_types,
            HomeSectionMode.SETS to R.string.home_tab_sets,
        )) {
            val selected = sectionMode == mode
            Box(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(16.dp))
                    .background(
                        if (selected) AppColors.Selection else Color.Transparent,
                        RoundedCornerShape(16.dp),
                    )
                    .clickable { onSectionModeChange(mode) }
                    .padding(vertical = 7.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = stringResource(label),
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (selected) AppColors.TextPrimary else AppColors.TextSecondary,
                )
            }
        }
    }
}

@Composable
private fun PinnedObjectsStrip(
    pinnedObjects: List<PkmObject>,
    allTypes: List<ObjectType>,
    onNavigateToObject: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "📌 " + stringResource(R.string.home_section_pinned),
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = AppColors.TextSecondary,
            )
            Text(
                text = pluralStringResource(R.plurals.set_n_objects, pinnedObjects.size, pinnedObjects.size),
                fontSize = 11.sp,
                color = AppColors.TextTertiary,
            )
        }

        LazyRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(pinnedObjects, key = { "pin_${it.id}" }) { obj ->
                val objType = allTypes.find { t -> t.id == obj.typeId }
                val typeColor = runCatching {
                    Color((objType?.colorHex ?: "#FFB522").toColorInt())
                }.getOrDefault(AppColors.Accent)

                Row(
                    modifier = Modifier
                        .widthIn(min = 165.dp, max = 230.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(AppColors.Surface, RoundedCornerShape(12.dp))
                        .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
                        .clickable { onNavigateToObject(obj.id) }
                        .padding(horizontal = 11.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    TypeChip(
                        typeId = obj.typeId,
                        size = 28.dp,
                        emoji = obj.icon?.emoji?.takeIf { it.isNotBlank() } ?: objType?.icon?.emoji,
                        tone = typeTone(obj.typeId, typeColor),
                    )

                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = obj.plainTitle.ifBlank { stringResource(R.string.untitled_object) },
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (objType != null) {
                            Text(
                                text = objType.localizedName(),
                                fontSize = 10.sp,
                                color = AppColors.TextSecondary,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
    }
}
