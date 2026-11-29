package org.yaop.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.yaop.R
import org.yaop.YaopApp
import org.yaop.core.crypto.vault.Bip39Runtime
import org.yaop.core.crypto.vault.Login
import org.yaop.core.pairing.LoginRelay
import org.yaop.ui.theme.AppColors
import java.security.SecureRandom

/** Settings › Vault: turn password sign-in on, change it or turn it off (spec/auth.md §The account). */
@Composable
internal fun ServerAccountPane() {
    val context = LocalContext.current
    val app = context.applicationContext as YaopApp
    val sync = app.syncManager
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf<String?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var messageRes by remember { mutableStateOf<Int?>(null) }
    var busy by remember { mutableStateOf(false) }
    val online = sync.serverUrl.isNotBlank() && sync.bearerToken.isNotBlank()

    LaunchedEffect(Unit) {
        if (!online) return@LaunchedEffect
        current = withContext(Dispatchers.IO) { runCatching { LoginRelay(sync.serverUrl).account(sync.bearerToken) }.getOrNull() }
        current?.let { username = it }
        loaded = true
    }

    fun save() {
        val user = Login.normalizeUsername(username.trim())
        if (user == null) { messageRes = R.string.signin_err_username; return }
        if (!Login.passwordOk(password, user)) { messageRes = R.string.signin_password_rule; return }
        busy = true
        scope.launch {
            val ok = withContext(Dispatchers.IO) {
                runCatching {
                    val vk = app.repository.vaultSession()?.vaultKey?.key ?: error("no vault")
                    LoginRelay(sync.serverUrl).putAccount(sync.bearerToken, user, password, vk)
                }.isSuccess
            }
            busy = false
            if (ok) { current = user; password = ""; messageRes = R.string.signin_account_saved } else messageRes = R.string.signin_err_generic
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.signin_account_hint), fontSize = 12.sp, color = AppColors.TextSecondary)
        Text(
            when {
                !online -> stringResource(R.string.signin_err_network)
                current != null -> stringResource(R.string.signin_account_on, current!!)
                loaded -> stringResource(R.string.signin_account_off)
                else -> "…"
            }
        )
        OutlinedTextField(username, { username = it }, Modifier.fillMaxWidth(), singleLine = true,
            label = { Text(stringResource(R.string.signin_username)) })
        OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), singleLine = true,
            label = { Text(stringResource(R.string.signin_password)) },
            supportingText = { Text(stringResource(R.string.signin_password_rule)) },
            textStyle = androidx.compose.ui.text.TextStyle(fontFamily = FontFamily.Monospace))
        TextButton({
            val r = ByteArray(9).also { SecureRandom().nextBytes(it) }
            password = Login.passphrase(r, Bip39Runtime.fromAssets(context).words)
        }) { Text(stringResource(R.string.signin_generate)) }
        OutlinedButton({ save() }, Modifier.fillMaxWidth(), enabled = online && !busy && password.isNotEmpty()) {
            Text(stringResource(R.string.signin_account_save))
        }
        if (current != null) TextButton(enabled = !busy, onClick = {
            busy = true
            scope.launch {
                val ok = withContext(Dispatchers.IO) { runCatching { LoginRelay(sync.serverUrl).deleteAccount(sync.bearerToken) }.isSuccess }
                busy = false
                if (ok) current = null else messageRes = R.string.signin_err_generic
            }
        }) { Text(stringResource(R.string.signin_account_turn_off), color = AppColors.Danger) }
        messageRes?.let { Text(stringResource(it), color = if (it == R.string.signin_account_saved) AppColors.Accent else AppColors.Danger) }
    }
}
