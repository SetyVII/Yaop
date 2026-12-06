package org.yaop.ui.onboarding

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.yaop.R
import org.yaop.core.crypto.vault.Bip39Runtime
import org.yaop.core.pairing.LoginRelay
import org.yaop.core.pairing.LoginRelay.Failure
import org.yaop.core.sync.deviceIdFor
import org.yaop.ui.theme.AppColors

/**
 * Sign in on this phone with the server, username and password (spec/auth.md): an enrolled
 * device approves and sends the VK, or the typed phrase replaces the approval. [onVk] gets the
 * VK, its epoch, the server and this device's own token.
 */
@Composable
internal fun SignInStep(onVk: (ByteArray, Long, String, String) -> Unit, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var url by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var phrase by remember { mutableStateOf<String?>(null) }
    var stage by remember { mutableStateOf(0) } // 0 idle, 1 deriving, 2 waiting
    var code by remember { mutableStateOf<String?>(null) }
    var errorRes by remember { mutableStateOf<Int?>(null) }
    var job by remember { mutableStateOf<Job?>(null) }
    val deviceName = android.os.Build.MODEL ?: "Android"

    fun failure(e: Throwable): Int = when ((e as? LoginRelay.LoginException)?.failure) {
        Failure.NETWORK -> R.string.signin_err_network
        Failure.USERNAME -> R.string.signin_err_username
        Failure.CREDENTIALS -> R.string.signin_err_credentials
        Failure.RATE -> R.string.signin_err_rate
        Failure.DENIED -> R.string.signin_err_denied
        Failure.EXPIRED -> R.string.signin_err_expired
        Failure.KDF -> R.string.signin_err_kdf
        else -> R.string.signin_err_generic
    }

    fun go() {
        errorRes = null; code = null; stage = 1
        job = scope.launch {
            val base = url.trim().trimEnd('/')
            if (!org.yaop.core.sync.ServerUrlPolicy.ok(base)) { errorRes = R.string.sync_settings_insecure; stage = 0; return@launch }
            try {
                val relay = LoginRelay(base)
                val (user, authKey) = withContext(Dispatchers.Default) { relay.prepare(username, password) }
                val typed = phrase
                if (typed != null) {
                    val vk = runCatching {
                        Bip39Runtime.fromAssets(context).mnemonicToEntropy(typed.lowercase().trim().split(Regex("\\s+")).joinToString(" "))
                    }.getOrNull()
                    if (vk == null) { errorRes = R.string.onb_err_checksum; stage = 0; return@launch }
                    val token = withContext(Dispatchers.IO) { relay.loginWithPhrase(user, authKey, vk, deviceIdFor(context), deviceName) }
                    onVk(vk, 1L, base, token)
                    return@launch
                }
                val device = relay.NewDevice(user, authKey)
                withContext(Dispatchers.IO) { device.request(deviceName) }
                stage = 2
                // The server keeps a pending sign-in for 5 minutes.
                repeat(200) {
                    if (code == null) code = withContext(Dispatchers.IO) { device.pollCode() }
                    val opened = if (code != null) withContext(Dispatchers.IO) { device.pollVk() } else null
                    if (opened != null) {
                        val token = withContext(Dispatchers.IO) { device.enroll(deviceIdFor(context), deviceName) }
                        onVk(opened.vk, opened.keyEpoch, base, token)
                        return@launch
                    }
                    delay(1500)
                }
                errorRes = R.string.signin_err_expired
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                errorRes = failure(e)
            }
            stage = 0; code = null
        }
    }

    org.yaop.ui.common.ScreenTitle(stringResource(R.string.signin_title))
    Text(stringResource(R.string.signin_hint), color = AppColors.TextSecondary)
    val editable = stage == 0
    OutlinedTextField(
        value = url, onValueChange = { url = it }, enabled = editable, singleLine = true,
        label = { Text(stringResource(R.string.signin_server)) },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = username, onValueChange = { username = it }, enabled = editable, singleLine = true,
        label = { Text(stringResource(R.string.signin_username)) },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii), modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = password, onValueChange = { password = it }, enabled = editable, singleLine = true,
        label = { Text(stringResource(R.string.signin_password)) },
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth(),
    )
    phrase?.let { p ->
        OutlinedTextField(
            value = p, onValueChange = { phrase = it }, enabled = editable, minLines = 3,
            label = { Text(stringResource(R.string.signin_phrase)) }, modifier = Modifier.fillMaxWidth(),
        )
    }
    when {
        stage == 1 -> Text(stringResource(R.string.signin_deriving), color = AppColors.TextSecondary)
        stage == 2 && code != null -> {
            Text(stringResource(R.string.signin_compare), color = AppColors.TextSecondary)
            Text(code!!.chunked(3).joinToString(" "), fontSize = 40.sp, fontFamily = FontFamily.Monospace, color = AppColors.Accent)
        }
        stage == 2 -> Text(stringResource(R.string.signin_waiting), color = AppColors.TextSecondary)
    }
    errorRes?.let { Text(stringResource(it), color = AppColors.Danger) }
    if (editable) {
        Button(
            { go() }, Modifier.fillMaxWidth(),
            enabled = url.isNotBlank() && username.isNotBlank() && password.isNotEmpty(),
        ) { Text(stringResource(if (phrase != null) R.string.signin_phrase_go else R.string.signin_go)) }
        if (phrase == null) TextButton({ phrase = "" }) { Text(stringResource(R.string.signin_use_phrase)) }
    }
    TextButton({ job?.cancel(); onBack() }) { Text(stringResource(R.string.onb_back)) }
}
