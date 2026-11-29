package org.yaop.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.widget.Toast
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.yaop.R
import org.yaop.YaopApp
import org.yaop.core.pairing.LoginRelay
import org.yaop.ui.theme.AppColors

/**
 * "Is it you?" for a password sign-in on another device (spec/auth.md). Shown while the app is
 * open: the stream's `login_request` and the list read on connect feed [SyncManager.loginRequests].
 * Review answers the request (both screens show the code); Approve is never the default.
 */
@Composable
fun LoginApprovalDialog() {
    val context = LocalContext.current
    val app = context.applicationContext as YaopApp
    val sync = app.syncManager
    val scope = rememberCoroutineScope()
    val requests by sync.loginRequests.collectAsState()
    val request = requests.firstOrNull() ?: return
    var approval by remember(request.loginId) { mutableStateOf<LoginRelay.Approval?>(null) }
    var busy by remember(request.loginId) { mutableStateOf(false) }
    val approvedText = stringResource(R.string.signin_approved)
    val failedText = stringResource(R.string.signin_err_generic)

    fun close() {
        approval?.shared?.fill(0)
        sync.dismissLoginRequest(request.loginId)
    }

    fun run(block: suspend (LoginRelay) -> Unit) {
        busy = true
        scope.launch {
            val ok = runCatching { withContext(Dispatchers.IO) { block(LoginRelay(sync.serverUrl)) } }.isSuccess
            busy = false
            if (!ok) { Toast.makeText(context, failedText, Toast.LENGTH_SHORT).show(); close() }
        }
    }

    val platform = stringResource(
        when (request.platform) {
            "android" -> R.string.signin_platform_android
            "desktop" -> R.string.signin_platform_desktop
            else -> R.string.signin_platform_web
        }
    )
    AlertDialog(
        onDismissRequest = { close() },
        title = { Text(stringResource(R.string.signin_request_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(stringResource(R.string.signin_request_body, request.name, platform))
                approval?.let {
                    Text(stringResource(R.string.signin_compare), color = AppColors.TextSecondary, fontSize = 13.sp)
                    Text(it.code.chunked(3).joinToString(" "), fontSize = 34.sp, fontFamily = FontFamily.Monospace, color = AppColors.Accent)
                }
            }
        },
        confirmButton = {
            val a = approval
            if (a == null) {
                TextButton(enabled = !busy, onClick = { run { approval = it.answer(sync.bearerToken, request) } }) {
                    Text(stringResource(R.string.signin_review))
                }
            } else {
                TextButton(enabled = !busy, onClick = {
                    run { relay ->
                        val vk = app.repository.vaultSession()?.vaultKey ?: error("no vault")
                        relay.approve(sync.bearerToken, a, vk.key, vk.keyEpoch)
                        withContext(Dispatchers.Main) { Toast.makeText(context, approvedText, Toast.LENGTH_SHORT).show(); close() }
                    }
                }) { Text(stringResource(R.string.signin_approve)) }
            }
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = {
                run { relay -> relay.deny(sync.bearerToken, request.loginId); withContext(Dispatchers.Main) { close() } }
            }) { Text(stringResource(R.string.signin_deny), color = AppColors.Danger) }
        },
    )
}
