package org.yaop.ui.editor

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.AssetMeta
import org.yaop.core.model.Block
import org.yaop.core.model.PkmObject
import org.yaop.core.model.ObjectType
import org.yaop.core.model.PropertyDefinition
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.toPlainText
import org.yaop.ui.common.ObjectCard
import org.yaop.ui.common.TypeBadge
import org.yaop.ui.common.resolveAudioAssetId
import org.yaop.ui.common.resolveImageAssetId
import org.yaop.ui.theme.AppColors

@Composable
internal fun ObjectPropertiesTab(
    obj: PkmObject,
    currentType: ObjectType?,
    propertyDefs: List<PropertyDefinition>,
    onPropertyChange: (String, PropertyValue) -> Unit,
    onAddCustomProperty: (PropertyDefinition) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 8.dp)
            .padding(bottom = 40.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(AppColors.Surface, RoundedCornerShape(12.dp))
                .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(12.dp))
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (!obj.icon?.emoji.isNullOrBlank()) {
                Text(text = obj.icon.emoji, fontSize = 24.sp)
                Spacer(modifier = Modifier.width(10.dp))
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = obj.plainTitle.ifBlank { stringResource(R.string.title_placeholder) },
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AppColors.TextPrimary,
                )
                if (currentType != null) {
                    Spacer(modifier = Modifier.height(2.dp))
                    TypeBadge(type = currentType)
                }
            }
        }

        Spacer(modifier = Modifier.height(16.dp))

        PropertiesSection(
            propertyDefs = propertyDefs,
            properties = obj.properties,
            onPropertyChange = onPropertyChange,
            onAddCustomProperty = onAddCustomProperty,
        )

        Spacer(modifier = Modifier.height(60.dp))
    }
}

@Composable
internal fun ObjectReferencesTab(
    outgoingObjects: List<PkmObject>,
    backlinks: List<PkmObject>,
    attachmentBlocks: List<Block>,
    objectAssets: List<AssetMeta>,
    allActiveObjects: List<PkmObject>,
    allTypes: List<ObjectType>,
    onNavigateToObject: (String) -> Unit,
) {
    val assetsById = remember(objectAssets) { objectAssets.associateBy { it.id } }
    val imageFallbackLabel = stringResource(R.string.block_type_image)
    val audioFallbackLabel = stringResource(R.string.block_type_audio)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 8.dp)
            .padding(bottom = 40.dp),
    ) {
        // 1. Outgoing references
        Text(
            text = stringResource(R.string.section_outgoing_references, outgoingObjects.size),
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
            color = AppColors.TextSecondary,
        )
        Spacer(modifier = Modifier.height(8.dp))
        if (outgoingObjects.isEmpty()) {
            Text(
                text = stringResource(R.string.no_outgoing_references),
                fontSize = 13.sp,
                color = AppColors.TextTertiary,
                modifier = Modifier.padding(vertical = 4.dp),
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                outgoingObjects.forEach { outObj ->
                    val outType = allTypes.find { type -> type.id == outObj.typeId }
                    ObjectCard(
                        obj = outObj,
                        type = outType,
                        onClick = { onNavigateToObject(outObj.id) },
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        // 2. Incoming references / Backlinks
        Text(
            text = stringResource(R.string.section_incoming_references, backlinks.size),
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
            color = AppColors.TextSecondary,
        )
        Spacer(modifier = Modifier.height(8.dp))
        if (backlinks.isEmpty()) {
            Text(
                text = stringResource(R.string.no_incoming_references),
                fontSize = 13.sp,
                color = AppColors.TextTertiary,
                modifier = Modifier.padding(vertical = 4.dp),
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                backlinks.forEach { referringObj ->
                    val refType = allTypes.find { type -> type.id == referringObj.typeId }
                    ObjectCard(
                        obj = referringObj,
                        type = refType,
                        onClick = { onNavigateToObject(referringObj.id) },
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        // 3. Attachments / Media
        Text(
            text = stringResource(R.string.section_attachments, attachmentBlocks.size),
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
            color = AppColors.TextSecondary,
        )
        Spacer(modifier = Modifier.height(8.dp))
        if (attachmentBlocks.isEmpty()) {
            Text(
                text = stringResource(R.string.no_attachments),
                fontSize = 13.sp,
                color = AppColors.TextTertiary,
                modifier = Modifier.padding(vertical = 4.dp),
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                attachmentBlocks.forEach { attBlock ->
                    val linkedMediaObj = when (attBlock) {
                        is Block.Image -> allActiveObjects.find {
                            (it.typeId == "image" || it.typeId == "type_image") &&
                                resolveImageAssetId(it) == attBlock.assetId
                        }
                        is Block.Audio -> allActiveObjects.find {
                            (it.typeId == "audio" || it.typeId == "type_audio") &&
                                resolveAudioAssetId(it) == attBlock.assetId
                        }
                        else -> null
                    }
                    val (iconEmoji, labelText) = when (attBlock) {
                        is Block.Image -> {
                            val assetName = linkedMediaObj?.plainTitle?.takeIf { it.isNotBlank() }
                                ?: assetsById[attBlock.assetId]?.name
                                ?: attBlock.caption.toPlainText().takeIf { it.isNotBlank() }
                                ?: imageFallbackLabel
                            "🖼️" to assetName
                        }
                        is Block.Audio -> {
                            val assetName = linkedMediaObj?.plainTitle?.takeIf { it.isNotBlank() }
                                ?: assetsById[attBlock.assetId]?.name
                                ?: audioFallbackLabel
                            "🎙️" to "$assetName (${formatDurationSeconds(attBlock.durationSeconds)})"
                        }
                        is Block.Pdf -> "📄" to attBlock.fileName
                        else -> "📎" to attBlock.id
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(AppColors.Surface, RoundedCornerShape(8.dp))
                            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(8.dp))
                            .then(
                                if (linkedMediaObj != null) {
                                    Modifier.clickable { onNavigateToObject(linkedMediaObj.id) }
                                } else {
                                    Modifier
                                },
                            )
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(text = iconEmoji, fontSize = 20.sp)
                        Spacer(modifier = Modifier.width(10.dp))
                        Text(
                            text = labelText,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextPrimary,
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(60.dp))
    }
}
