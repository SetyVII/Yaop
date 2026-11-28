package org.yaop.core.security

import android.content.Context
import android.os.SystemClock
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.yaop.core.crypto.vault.Bip39
import java.security.MessageDigest

/**
 * Local app lock (spec §15.5, plan app lock). The unlock method is the device's own biometric or
 * screen credential (BiometricPrompt, see ui/lock), so there is no app-specific PIN to forget.
 *
 * Scope (documented decision): this is a UI gate. The VK stays wrapped by the Android Keystore
 * and background sync keeps working while locked; what the lock protects is anyone holding the
 * unlocked phone from reading the vault. Share/quick-capture only write into the local database
 * and show nothing, so they do not need to unlock.
 */
class AppLock(context: Context) {

    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private var backgroundedAt: Long? = null

    private val _locked = MutableStateFlow(policy().enabled)
    val locked: StateFlow<Boolean> = _locked.asStateFlow()

    fun policy() = AppLockPolicy(
        enabled = prefs.getBoolean(KEY_ENABLED, false),
        timeoutMs = AppLockPolicy.minutesToMs(prefs.getInt(KEY_TIMEOUT_MIN, 1)),
    )

    var enabled: Boolean
        get() = prefs.getBoolean(KEY_ENABLED, false)
        set(v) {
            prefs.edit().putBoolean(KEY_ENABLED, v).apply()
            if (!v) _locked.value = false
        }

    var timeoutMinutes: Int
        get() = prefs.getInt(KEY_TIMEOUT_MIN, 1)
        set(v) = prefs.edit().putInt(KEY_TIMEOUT_MIN, v).apply()

    /** Hide content from recents and screenshots. */
    var secureScreen: Boolean
        get() = prefs.getBoolean(KEY_SECURE, false)
        set(v) = prefs.edit().putBoolean(KEY_SECURE, v).apply()

    /** Cold start is already covered by the initial [locked] value; only real background trips count. */
    fun onBackgrounded(changingConfigurations: Boolean) {
        if (changingConfigurations || _locked.value) return
        backgroundedAt = SystemClock.elapsedRealtime()
    }

    fun onForegrounded() {
        val since = backgroundedAt ?: return
        backgroundedAt = null
        if (policy().shouldLock(SystemClock.elapsedRealtime(), since)) _locked.value = true
    }

    fun unlock() {
        _locked.value = false
    }

    var username: String
        get() = prefs.getString(KEY_USERNAME, "")?.trim().orEmpty()
        private set(v) = prefs.edit().putString(KEY_USERNAME, v.trim()).apply()

    val hasCredentials: Boolean
        get() = username.isNotEmpty() && !prefs.getString(KEY_PASSWORD_HASH, null).isNullOrEmpty()

    fun setCredentials(user: String, password: String): Boolean {
        val cleanUser = user.trim()
        if (cleanUser.isEmpty() || password.length < PasswordHash.MIN_PASSWORD_LENGTH) return false
        val encoded = PasswordHash.hash(password)
        prefs.edit()
            .putString(KEY_USERNAME, cleanUser)
            .putString(KEY_PASSWORD_HASH, encoded)
            .putBoolean(KEY_ENABLED, true)
            .apply()
        return true
    }

    fun clearCredentials() {
        prefs.edit()
            .remove(KEY_USERNAME)
            .remove(KEY_PASSWORD_HASH)
            .apply()
    }

    fun unlockWithCredentials(user: String, password: String): Boolean {
        val storedUser = username
        val storedHash = prefs.getString(KEY_PASSWORD_HASH, null).orEmpty()
        if (storedUser.isEmpty() || storedHash.isEmpty()) return false
        if (PasswordHash.normalizeUsername(user) != PasswordHash.normalizeUsername(storedUser)) return false
        if (!PasswordHash.verify(password, storedHash)) return false
        unlock()
        return true
    }

    fun recoverWithPhrase(
        phrase: String,
        expectedVaultKey: ByteArray,
        newUsername: String,
        newPassword: String,
        bip39: Bip39,
    ): Boolean {
        val cleanUser = newUsername.trim()
        if (cleanUser.isEmpty() || newPassword.length < PasswordHash.MIN_PASSWORD_LENGTH) return false
        val normalized = phrase.trim().lowercase().replace(Regex("\\s+"), " ")
        val derived = runCatching { bip39.mnemonicToEntropy(normalized) }.getOrNull() ?: return false
        if (!MessageDigest.isEqual(derived, expectedVaultKey)) return false
        if (!setCredentials(cleanUser, newPassword)) return false
        unlock()
        return true
    }

    private companion object {
        const val PREFS = "yaop_app_lock"
        const val KEY_ENABLED = "enabled"
        const val KEY_TIMEOUT_MIN = "timeout_min"
        const val KEY_SECURE = "secure_screen"
        const val KEY_USERNAME = "username"
        const val KEY_PASSWORD_HASH = "password_hash"
    }
}
