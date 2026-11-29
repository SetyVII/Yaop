package org.yaop.core.pairing

import org.json.JSONArray
import org.json.JSONObject
import org.yaop.core.crypto.vault.Login
import org.yaop.core.crypto.vault.Pairing
import java.security.SecureRandom
import java.util.Base64

/**
 * Username + password sign-in over `/v1/auth/…` (spec/auth.md). [NewDevice] is this phone
 * signing in; [Approver] answers "is it you?" for another device; the account calls belong to
 * Settings. The password is stretched here and never leaves the device; the VK only travels
 * sealed like in QR pairing.
 */
class LoginRelay(baseUrl: String) {

    private val base = baseUrl.trim().trimEnd('/')

    enum class Failure { NETWORK, USERNAME, CREDENTIALS, RATE, DENIED, EXPIRED, KDF, TRANSFER, SERVER }

    class LoginException(val failure: Failure, val retryAfterSeconds: Int = 0) : Exception("login: $failure")

    data class Request(val loginId: String, val name: String, val platform: String, val ephPub: String)

    private fun call(method: String, path: String, body: JSONObject? = null, token: String? = null, raw: ByteArray? = null, extra: Map<String, String> = emptyMap()): ByteArray {
        val headers = HashMap(extra)
        if (token != null) headers["Authorization"] = "Bearer $token"
        val (code, bytes) = relayRequest(
            base, method, path,
            raw ?: body?.toString()?.toByteArray(),
            if (raw != null) "application/octet-stream" else if (body != null) "application/json" else null,
            headers,
        )
        when {
            code in 200..299 -> return bytes
            code == -1 -> throw LoginException(Failure.NETWORK)
            code == 401 -> throw LoginException(Failure.CREDENTIALS)
            code == 429 -> throw LoginException(Failure.RATE, 900)
            code == 404 || code == 409 -> throw LoginException(Failure.EXPIRED)
            else -> throw LoginException(Failure.SERVER)
        }
    }

    private fun json(bytes: ByteArray) = if (bytes.isEmpty()) JSONObject() else JSONObject(String(bytes))

    /** Prelogin + Argon2id: everything before anything identifying leaves the phone. */
    fun prepare(username: String, password: String): Pair<String, String> {
        val user = Login.normalizeUsername(username.trim()) ?: throw LoginException(Failure.USERNAME)
        val pre = json(call("GET", "/v1/auth/prelogin?username=$user"))
        val k = pre.optJSONObject("kdf")
        val kdf = if (k == null) Login.DEFAULT_KDF else Login.Kdf(k.optString("alg"), k.optInt("m"), k.optInt("t"), k.optInt("p"))
        if (!Login.kdfOk(kdf)) throw LoginException(Failure.KDF)
        val salt = runCatching { Base64.getUrlDecoder().decode(pre.getString("salt")) }.getOrNull()
            ?: throw LoginException(Failure.KDF)
        val stretched = Login.stretch(password, salt, kdf)
        return user to Login.authKey(stretched).also { stretched.fill(0) }
    }

    /** The new device: request, wait for the answer (code), wait for the approval (VK + token). */
    inner class NewDevice(private val username: String, private val authKey: String) {
        private val priv = Pairing.generatePrivateKey()
        var loginId: String = ""
            private set
        private var shared: ByteArray? = null

        fun request(name: String) {
            val body = JSONObject().put("username", username).put("auth_key", authKey)
                .put("eph_pub", Pairing.encodePub(Pairing.publicKeyOf(priv))).put("name", name).put("platform", "android")
            loginId = json(call("POST", "/v1/auth/login", body)).getString("login_id")
        }

        private fun state(): JSONObject {
            val s = json(call("GET", "/v1/auth/login/$loginId"))
            if (s.optString("state") == "denied") throw LoginException(Failure.DENIED)
            return s
        }

        /** The 6 digits once an enrolled device answered; null while nobody did. */
        fun pollCode(): String? {
            val s = state()
            val aPub = if (s.isNull("a_pub")) return null else Pairing.decodePub(s.getString("a_pub")) ?: throw LoginException(Failure.SERVER)
            val sh = Pairing.sharedSecret(priv, aPub) ?: throw LoginException(Failure.SERVER)
            shared = sh
            return Pairing.shortCode(sh)
        }

        /** The VK once approved; null while waiting. */
        fun pollVk(): Pairing.OpenedVk? {
            val sh = shared ?: return null
            if (!state().optBoolean("has_transfer")) return null
            val env = call("GET", "/v1/auth/login/$loginId/transfer")
            return Pairing.openVk(sh, loginId, env) ?: throw LoginException(Failure.TRANSFER)
        }

        fun enroll(deviceId: String, name: String): String {
            val sh = shared ?: throw LoginException(Failure.SERVER)
            val body = JSONObject().put("device_id", deviceId).put("name", name).put("enroll_key", Pairing.enrollKey(sh))
            return json(call("POST", "/v1/auth/login/$loginId/enroll", body)).getString("token")
        }
    }

    /** No device at hand: the typed phrase replaces the approval. */
    fun loginWithPhrase(username: String, authKey: String, vk: ByteArray, deviceId: String, name: String): String {
        val body = JSONObject().put("username", username).put("auth_key", authKey).put("recovery_key", Login.recoveryKey(vk))
            .put("device_id", deviceId).put("name", name).put("platform", "android")
        return json(call("POST", "/v1/auth/login", body)).getString("token")
    }

    // ── The approving device ─────────────────────────────────────────────────────

    fun pending(token: String): List<Request> {
        val arr: JSONArray = json(call("GET", "/v1/auth/logins", token = token)).optJSONArray("logins") ?: JSONArray()
        return (0 until arr.length()).map { arr.getJSONObject(it) }.map {
            Request(it.getString("login_id"), it.optString("name"), it.optString("platform"), it.getString("eph_pub"))
        }
    }

    class Approval(val request: Request, val shared: ByteArray, val code: String)

    /** Opening the request answers it: both screens can now show the same digits. */
    fun answer(token: String, request: Request): Approval {
        val priv = Pairing.generatePrivateKey()
        call("POST", "/v1/auth/login/${request.loginId}/answer", JSONObject().put("a_pub", Pairing.encodePub(Pairing.publicKeyOf(priv))), token)
        val peer = Pairing.decodePub(request.ephPub) ?: throw LoginException(Failure.SERVER)
        val sh = Pairing.sharedSecret(priv, peer) ?: throw LoginException(Failure.SERVER)
        priv.fill(0)
        return Approval(request, sh, Pairing.shortCode(sh))
    }

    fun approve(token: String, approval: Approval, vk: ByteArray, keyEpoch: Long) {
        val env = Pairing.sealVk(approval.shared, approval.request.loginId, vk, keyEpoch)
        call("POST", "/v1/auth/login/${approval.request.loginId}/approve", token = token, raw = env,
            extra = mapOf("X-YAOP-Enroll-Key" to Pairing.enrollKey(approval.shared)))
    }

    fun deny(token: String, loginId: String) {
        call("POST", "/v1/auth/login/$loginId/deny", token = token)
    }

    // ── The account (Settings) ───────────────────────────────────────────────────

    /** The account's username, or null when password sign-in is off. */
    fun account(token: String): String? = try {
        json(call("GET", "/v1/auth/account", token = token)).optString("username").takeIf { it.isNotBlank() }
    } catch (e: LoginException) {
        if (e.failure == Failure.EXPIRED) null else throw e
    }

    fun putAccount(token: String, username: String, password: String, vk: ByteArray) {
        val user = Login.normalizeUsername(username.trim()) ?: throw LoginException(Failure.USERNAME)
        val salt = ByteArray(Login.SALT_BYTES).also { SecureRandom().nextBytes(it) }
        val stretched = Login.stretch(password, salt, Login.DEFAULT_KDF)
        val authKey = Login.authKey(stretched).also { stretched.fill(0) }
        val kdf = JSONObject().put("alg", "argon2id").put("m", Login.DEFAULT_KDF.m).put("t", Login.DEFAULT_KDF.t).put("p", Login.DEFAULT_KDF.p)
        val body = JSONObject().put("username", user).put("salt", Base64.getUrlEncoder().withoutPadding().encodeToString(salt))
            .put("kdf", kdf).put("auth_key", authKey).put("recovery_key", Login.recoveryKey(vk))
        call("PUT", "/v1/auth/account", body, token)
    }

    fun deleteAccount(token: String) {
        call("DELETE", "/v1/auth/account", token = token)
    }
}
