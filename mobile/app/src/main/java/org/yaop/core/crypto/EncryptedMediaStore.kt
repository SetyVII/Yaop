package org.yaop.core.crypto

import android.content.Context
import android.util.Base64
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Manages the encrypted local storage for assets (images, PDFs, audio recordings).
 * Files are encrypted and decrypted in memory or streaming mode, so unencrypted data
 * is never stored on disk.
 */
class EncryptedMediaStore(
    private val context: Context,
    private val keyStoreVault: AndroidKeyStoreVault
) : AssetStorage {
    private val mediaDir: File by lazy {
        File(context.filesDir, "vault_media").apply { if (!exists()) mkdirs() }
    }

    /**
     * Encrypts and writes media bytes to disk, returning the relative file path.
     */
    override fun saveMedia(assetId: String, data: ByteArray, mimeType: String): File {
        val extension = extensionForMime(mimeType)
        val targetFile = mediaFile(assetId, extension)

        val aad = "asset/$assetId".toByteArray(Charsets.UTF_8)
        val encryptedBytes = keyStoreVault.encrypt(data, aad)
        targetFile.writeBytes(encryptedBytes)
        return targetFile
    }

    /**
     * Reads and decrypts an encrypted media file from disk into RAM.
     */
    override fun readMedia(assetId: String, mimeType: String): ByteArray? {
        if (!isSafeAssetId(assetId)) return null
        val extension = extensionForMime(mimeType)
        val file = mediaFile(assetId, extension)
        if (!file.exists()) return null

        val aad = "asset/$assetId".toByteArray(Charsets.UTF_8)
        return runCatching {
            keyStoreVault.decrypt(file.readBytes(), aad)
        }.getOrNull()
    }

    companion object {
        private val COMMON_EXTENSIONS = listOf("webp", "jpg", "png", "m4a", "pdf", "gif", "bin")
    }

    /**
     * Reads an asset without knowing its mime type upfront: locates the
     * encrypted file by checking common extensions first in O(1) time,
     * falling back to directory scan only if non-standard.
     */
    override fun readMediaAny(assetId: String): ByteArray? {
        val file = findMediaFile(assetId) ?: return null
        val aad = "asset/$assetId".toByteArray(Charsets.UTF_8)
        return runCatching {
            keyStoreVault.decrypt(file.readBytes(), aad)
        }.getOrNull()
    }

    private fun findMediaFile(assetId: String): File? {
        if (!isSafeAssetId(assetId)) return null
        for (ext in COMMON_EXTENSIONS) {
            val candidate = mediaFile(assetId, ext)
            if (candidate.exists()) return candidate
        }
        return mediaDir.listFiles()?.firstOrNull { it.name.startsWith("$assetId.") }
    }

    override fun hasMedia(assetId: String): Boolean = findMediaFile(assetId) != null

    /**
     * Deletes every encrypted file belonging to an asset id.
     */
    override fun deleteMediaAny(assetId: String): Boolean =
        if (!isSafeAssetId(assetId)) true else mediaDir.listFiles()?.filter { it.name.startsWith("$assetId.") }?.all { it.delete() } ?: true

    /**
     * Deletes an encrypted media file.
     */
    override fun deleteMedia(assetId: String, mimeType: String): Boolean {
        if (!isSafeAssetId(assetId)) return true
        val extension = extensionForMime(mimeType)
        val file = mediaFile(assetId, extension)
        return if (file.exists()) file.delete() else true
    }

    /** Asset ids arrive in synced ops: refuse any id that could leave [mediaDir]. */
    private fun mediaFile(assetId: String, extension: String): File {
        require(isSafeAssetId(assetId)) { "unsafe asset id" }
        return File(mediaDir, "$assetId.$extension.enc")
    }

    private fun extensionForMime(mime: String): String = when {
        mime.contains("webp") -> "webp"
        mime.contains("png") -> "png"
        mime.contains("jpeg") || mime.contains("jpg") -> "jpg"
        mime.contains("gif") -> "gif"
        mime == "application/pdf" -> "pdf"
        mime.startsWith("audio/") -> "m4a"
        else -> "bin"
    }
}

private val SAFE_ASSET_ID = Regex("[A-Za-z0-9_-]{1,128}")

/** Asset ids become file names: only [A-Za-z0-9_-], 1..128 chars (same rule as desktop). */
internal fun isSafeAssetId(assetId: String): Boolean = SAFE_ASSET_ID.matches(assetId)
