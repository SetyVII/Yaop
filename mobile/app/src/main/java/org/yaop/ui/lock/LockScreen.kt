package org.yaop.ui.lock

import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.yaop.R
import org.yaop.YaopApp
import org.yaop.core.crypto.vault.Bip39Runtime
import org.yaop.core.crypto.vault.VaultKeyStore
import org.yaop.ui.theme.AppButtonStyle
import org.yaop.ui.theme.AppColors
import org.yaop.ui.theme.AppLabelStyle

const val LOCK_AUTHENTICATORS = BIOMETRIC_WEAK or DEVICE_CREDENTIAL

fun canAuthenticate(activity: FragmentActivity): Boolean =
    BiometricManager.from(activity).canAuthenticate(LOCK_AUTHENTICATORS) ==
        BiometricManager.BIOMETRIC_SUCCESS

/**
 * Opaque lock screen: supports username + password sign-in with 24-word recovery,
 * as well as device biometrics / screen lock.
 */
@Composable
fun LockScreen(activity: FragmentActivity, onUnlocked: () -> Unit) {
    val app = activity.applicationContext as YaopApp
    val appLock = app.appLock
    val hasCredentials = appLock.hasCredentials
    val available = canAuthenticate(activity)
    val scope = rememberCoroutineScope()

    var recovering by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf(appLock.username) }
    var password by remember { mutableStateOf("") }
    var phrase by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var errorRes by remember { mutableStateOf<Int?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun promptBiometric() {
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle(activity.getString(R.string.lock_prompt_title))
            .setSubtitle(activity.getString(R.string.lock_prompt_subtitle))
            .setAllowedAuthenticators(LOCK_AUTHENTICATORS)
            .build()
        BiometricPrompt(
            activity,
            ContextCompat.getMainExecutor(activity),
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = onUnlocked()
            },
        ).authenticate(info)
    }

    // If no password credentials are configured, keep the original biometric auto-prompt.
    LaunchedEffect(hasCredentials, available) {
        if (!hasCredentials) {
            if (available) promptBiometric() else onUnlocked()
        }
    }

    Surface(Modifier.fillMaxSize(), color = Color.Transparent) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(32.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                stringResource(R.string.lock_section).uppercase(),
                style = AppLabelStyle,
                color = AppColors.TextTertiary,
            )
            Text(
                stringResource(if (recovering) R.string.lock_recover_title else R.string.lock_title),
                style = MaterialTheme.typography.headlineMedium,
                color = AppColors.TextPrimary,
            )

            if (hasCredentials && !recovering) {
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it; errorRes = null },
                    label = { Text(stringResource(R.string.lock_username_label)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it; errorRes = null },
                    label = { Text(stringResource(R.string.lock_password_label)) },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                )
                errorRes?.let { res ->
                    Text(stringResource(res), color = MaterialTheme.colorScheme.error)
                }
                Button(
                    enabled = !busy && username.isNotBlank() && password.isNotEmpty(),
                    onClick = {
                        busy = true
                        errorRes = null
                        scope.launch {
                            val ok = withContext(Dispatchers.Default) {
                                appLock.unlockWithCredentials(username, password)
                            }
                            busy = false
                            if (ok) {
                                password = ""
                                onUnlocked()
                            } else {
                                errorRes = R.string.lock_invalid_credentials
                            }
                        }
                    },
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = AppColors.Accent,
                        contentColor = AppColors.AccentInk,
                    ),
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                ) {
                    Text(stringResource(R.string.lock_sign_in).uppercase(), style = AppButtonStyle)
                }
                if (available) {
                    TextButton(onClick = ::promptBiometric) {
                        Text(stringResource(R.string.lock_biometric))
                    }
                }
                TextButton(onClick = { recovering = true; errorRes = null }) {
                    Text(stringResource(R.string.lock_forgot_password))
                }
            } else if (hasCredentials && recovering) {
                OutlinedTextField(
                    value = phrase,
                    onValueChange = { phrase = it; errorRes = null },
                    label = { Text(stringResource(R.string.lock_recover_phrase_label)) },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it; errorRes = null },
                    label = { Text(stringResource(R.string.lock_username_label)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = newPassword,
                    onValueChange = { newPassword = it; errorRes = null },
                    label = { Text(stringResource(R.string.lock_new_password_label)) },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                )
                errorRes?.let { res ->
                    Text(stringResource(res), color = MaterialTheme.colorScheme.error)
                }
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                ) {
                    TextButton(
                        onClick = { recovering = false; errorRes = null },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(stringResource(R.string.lock_back_to_login))
                    }
                    Button(
                        enabled = !busy && phrase.isNotBlank() && username.isNotBlank() && newPassword.length >= 6,
                        onClick = {
                            busy = true
                            errorRes = null
                            scope.launch {
                                val ok = withContext(Dispatchers.IO) {
                                    val session = VaultKeyStore(app.database.objectDao(), app.keyStoreVault).session()
                                    val expectedVk = session?.vaultKey?.key ?: return@withContext false
                                    val bip39 = Bip39Runtime.fromAssets(activity)
                                    appLock.recoverWithPhrase(phrase, expectedVk, username, newPassword, bip39)
                                }
                                busy = false
                                if (ok) {
                                    phrase = ""
                                    newPassword = ""
                                    recovering = false
                                    onUnlocked()
                                } else {
                                    errorRes = R.string.lock_recover_error
                                }
                            }
                        },
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = AppColors.Accent,
                            contentColor = AppColors.AccentInk,
                        ),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(stringResource(R.string.lock_recover_submit).uppercase(), style = AppButtonStyle)
                    }
                }
            } else {
                Button(
                    onClick = { if (available) promptBiometric() },
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = AppColors.Accent,
                        contentColor = AppColors.AccentInk,
                    ),
                    modifier = Modifier.padding(top = 28.dp),
                ) {
                    Text(stringResource(R.string.lock_unlock).uppercase(), style = AppButtonStyle)
                }
            }
        }
    }
}
