package org.yaop.ui.editor

import androidx.compose.foundation.Image
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import org.yaop.core.model.Block
import org.yaop.core.model.CanonicalTypeIds
import org.yaop.core.model.PkmObject
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.PropertyValue
import org.yaop.core.model.getWhiteboardData
import org.yaop.core.model.whiteboard.WhiteboardNodeContent
import org.yaop.ui.common.ObjectCard
import org.yaop.ui.common.resolveAudioAssetId
import org.yaop.ui.common.resolveImageAssetId

private val INLINE_MENTION_REGEX = Regex("""@\[([^]]+)]|\[\[([^]]+)]]""")

internal fun extractOutgoingObjectIds(
    obj: PkmObject,
    allActiveObjects: List<PkmObject>,
): List<String> {
    val ids = mutableSetOf<String>()
    val titleIndex = allActiveObjects.associateBy { it.plainTitle.trim().lowercase() }

    fun resolveByTitle(rawTitle: String): String? {
        val clean = rawTitle.substringAfterLast('/').trim().lowercase()
        return titleIndex[clean]?.id
    }

    obj.properties.forEach { (key, value) ->
        when (value) {
            is PropertyValue.ObjectRelation -> ids.addAll(value.targetObjectIds)
            is PropertyValue.MultiSelect -> {
                if (key == "tags" || key == "prop_tags") {
                    value.selectedOptionIds.forEach { tagIdOrName ->
                        val resolved = allActiveObjects.find {
                            it.id == tagIdOrName || it.plainTitle.equals(tagIdOrName, ignoreCase = true)
                        }?.id ?: tagIdOrName
                        ids.add(resolved)
                    }
                }
            }
            is PropertyValue.RichText -> value.spans.filterIsInstance<InlineSpan.Mention>().forEach {
                ids.add(it.targetObjectId)
            }
            else -> Unit
        }
    }

    fun scanSpans(spans: List<InlineSpan>) {
        spans.forEach { span ->
            when (span) {
                is InlineSpan.Mention -> ids.add(span.targetObjectId)
                is InlineSpan.Text -> {
                    INLINE_MENTION_REGEX.findAll(span.text).forEach { match ->
                        val token = (match.groups[1]?.value ?: match.groups[2]?.value).orEmpty()
                        resolveByTitle(token)?.let { ids.add(it) }
                    }
                }
                else -> Unit
            }
        }
    }

    obj.blocks.forEach { block ->
        when (block) {
            is Block.Paragraph -> scanSpans(block.spans)
            is Block.Heading -> scanSpans(block.spans)
            is Block.Todo -> scanSpans(block.spans)
            is Block.BulletList -> scanSpans(block.spans)
            is Block.NumberedList -> scanSpans(block.spans)
            is Block.AlphabeticList -> scanSpans(block.spans)
            is Block.RomanList -> scanSpans(block.spans)
            is Block.Quote -> scanSpans(block.spans)
            is Block.Callout -> scanSpans(block.spans)
            is Block.Toggle -> scanSpans(block.spans)
            is Block.ObjectEmbed -> ids.add(block.targetObjectId)
            is Block.Audio -> {
                if (block.assetId.isNotBlank()) {
                    allActiveObjects.find {
                        (it.typeId == "audio" || it.typeId == "type_audio") &&
                            resolveAudioAssetId(it) == block.assetId
                    }?.let { ids.add(it.id) }
                }
            }
            is Block.Image -> {
                if (block.assetId.isNotBlank()) {
                    allActiveObjects.find {
                        (it.typeId == "image" || it.typeId == "type_image") &&
                            resolveImageAssetId(it) == block.assetId
                    }?.let { ids.add(it.id) }
                }
            }
            is Block.Canvas -> {
                block.data.nodes.forEach { node ->
                    (node.content as? WhiteboardNodeContent.ObjectCard)?.let { card ->
                        ids.add(card.objectId)
                    }
                }
            }
            else -> Unit
        }
    }

    if (obj.typeId == CanonicalTypeIds.WHITEBOARD) {
        obj.getWhiteboardData().nodes.forEach { node ->
            (node.content as? WhiteboardNodeContent.ObjectCard)?.let { card ->
                ids.add(card.objectId)
            }
        }
    }

    return ids.filter { id -> id.isNotBlank() && (id != obj.id) }
}
