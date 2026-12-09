package org.yaop.ui.editor

import org.yaop.ui.common.privacyImage
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.pdf.PdfRenderer
import android.media.MediaMetadataRetriever
import android.os.ParcelFileDescriptor
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.YaopApp
import org.yaop.R
import org.yaop.core.crypto.EncryptedMediaStore
import org.yaop.core.model.Block
import org.yaop.ui.theme.AppColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Shared helpers for the media blocks (Image / Audio / Pdf). The raw bytes
 * live encrypted in [EncryptedMediaStore]; these composables decrypt on demand
 * into RAM and never persist unencrypted data on disk.
 */

private fun mediaStoreOf(context: Context): EncryptedMediaStore =
    (context.applicationContext as YaopApp).mediaStore

internal fun createEphemeralCacheFile(context: Context, prefix: String, suffix: String): File {
    val dir = File(context.cacheDir, "media_tmp").apply { if (!exists()) mkdirs() }
    return File.createTempFile(prefix, suffix, dir)
}

fun formatDurationSeconds(totalSeconds: Int): String {
    val safe = totalSeconds.coerceAtLeast(0)
    val minutes = safe / 60
    val seconds = safe % 60
    return String.format(Locale.US, "%02d:%02d", minutes, seconds)
}

private val maxMemoryKb = (Runtime.getRuntime().maxMemory() / 1024).toInt()
private val imageCacheSizeKb = (maxMemoryKb / 6).coerceIn(32 * 1024, 128 * 1024)
private val fullImageMemoryCache = object : LruCache<String, Bitmap>(imageCacheSizeKb) {
    override fun sizeOf(key: String, value: Bitmap): Int = (value.byteCount / 1024).coerceAtLeast(1)
}

/** Decrypted bytes for an asset, loaded once per assetId on IO. [refreshKey]
 *  flips after a new import so already-composed blocks re-read their bytes.
 *  If bytes are missing locally, asynchronously streams them from the server on-demand. */
@Composable
internal fun rememberDecryptedBytes(assetId: String, refreshKey: Boolean = false): ByteArray? {
    val context = LocalContext.current
    return produceState<ByteArray?>(initialValue = null, key1 = assetId, key2 = refreshKey) {
        if (assetId.isBlank()) return@produceState
        value = withContext(Dispatchers.IO) {
            val app = context.applicationContext as? YaopApp
            var bytes = mediaStoreOf(context).readMediaAny(assetId)
            if (bytes == null && app != null) {
                // Progressive on-demand fetch from Go server
                app.syncManager.downloadAssetIfMissing(assetId)
                bytes = mediaStoreOf(context).readMediaAny(assetId)
            }
            bytes
        }
    }.value
}

/** Decodes an image bitmap with high fidelity (up to 2560px for tablet screens). */
@Composable
internal fun rememberDecodedImageForPreview(assetId: String, refreshKey: Boolean = false): Bitmap? =
    rememberDecodedImage(assetId, refreshKey)

@Composable
internal fun rememberDecodedImage(assetId: String, refreshKey: Boolean = false): Bitmap? {
    if (assetId.isBlank()) return null
    val cached = if (!refreshKey) fullImageMemoryCache.get(assetId) else null
    val bytes = rememberDecryptedBytes(assetId, refreshKey)
    return produceState<Bitmap?>(initialValue = cached, key1 = bytes, key2 = refreshKey) {
        if (cached != null && !refreshKey) {
            value = cached
            return@produceState
        }
        val data = bytes ?: return@produceState
        value = withContext(Dispatchers.IO) {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
            val maxSide = 2560 // Match native 2.5K tablet resolution
            var sample = 1
            while (bounds.outWidth / sample > maxSide || bounds.outHeight / sample > maxSide) {
                sample *= 2
            }
            val opts = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.ARGB_8888
                inDither = true
            }
            val decoded = BitmapFactory.decodeByteArray(data, 0, data.size, opts)
            if (decoded != null) {
                fullImageMemoryCache.put(assetId, decoded)
            }
            decoded
        }
    }.value
}

/** Renders the first page of a decrypted PDF plus its page count using an isolated ephemeral file. */
@Composable
internal fun rememberPdfFirstPage(assetId: String, refreshKey: Boolean = false): Pair<Bitmap, Int>? {
    val context = LocalContext.current
    val bytes = rememberDecryptedBytes(assetId, refreshKey)
    return produceState<Pair<Bitmap, Int>?>(initialValue = null, key1 = bytes, key2 = refreshKey) {
        val data = bytes ?: return@produceState
        value = withContext(Dispatchers.IO) {
            var temp: File? = null
            try {
                temp = createEphemeralCacheFile(context, "pdf_preview_", ".pdf")
                temp.writeBytes(data)
                ParcelFileDescriptor.open(temp, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
                    PdfRenderer(fd).use { renderer ->
                        if (renderer.pageCount <= 0) return@withContext null
                        renderer.openPage(0).use { page ->
                            val scale = 720f / page.width.coerceAtLeast(1)
                            val bitmap = Bitmap.createBitmap(
                                (page.width * scale).toInt().coerceAtLeast(1),
                                (page.height * scale).toInt().coerceAtLeast(1),
                                Bitmap.Config.ARGB_8888,
                            )
                            page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                            bitmap to renderer.pageCount
                        }
                    }
                }
            } catch (_: Exception) {
                null
            } finally {
                temp?.delete()
            }
        }
    }.value
}

/** Page count of a decrypted PDF, computed on IO without shared filename collisions. */
suspend fun readPdfPageCount(context: Context, bytes: ByteArray): Int? =
    withContext(Dispatchers.IO) {
        var temp: File? = null
        try {
            temp = createEphemeralCacheFile(context, "pdf_count_", ".pdf")
            temp.writeBytes(bytes)
            ParcelFileDescriptor.open(temp, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
                PdfRenderer(fd).use { it.pageCount }
            }
        } catch (_: Exception) {
            null
        } finally {
            temp?.delete()
        }
    }

internal fun extractAudioDurationSeconds(file: File, fallbackElapsedMs: Long): Int {
    val retriever = MediaMetadataRetriever()
    val durationMs = try {
        retriever.setDataSource(file.absolutePath)
        retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
    } catch (_: Exception) {
        null
    } finally {
        runCatching { retriever.release() }
    }
    val effectiveMs = durationMs?.takeIf { it > 0L } ?: fallbackElapsedMs
    return (effectiveMs / 1000.0).roundToInt().coerceAtLeast(1)
}

/** PDF block: first-page thumbnail, file name and page count. */
@Composable
fun PdfBlockView(
    block: Block.Pdf,
    modifier: Modifier = Modifier,
    refreshKey: Boolean = false,
) {
    val preview = rememberPdfFirstPage(block.assetId, refreshKey)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(AppColors.Surface)
            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(14.dp)),
    ) {
        val page = preview?.first
        if (page != null) {
            Image(
                bitmap = page.asImageBitmap(),
                contentDescription = block.fileName,
                contentScale = ContentScale.FillWidth,
                modifier = Modifier.fillMaxWidth().privacyImage(),
            )
        } else {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 120.dp),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Filled.PictureAsPdf,
                    contentDescription = null,
                    tint = AppColors.TextTertiary,
                    modifier = Modifier.size(40.dp),
                )
            }
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = block.fileName,
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = AppColors.TextPrimary,
                modifier = Modifier.weight(1f),
                maxLines = 1,
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = stringResource(R.string.media_pdf_pages, preview?.second ?: block.pageCount),
                fontSize = 12.sp,
                color = AppColors.TextTertiary,
            )
        }
    }
}
