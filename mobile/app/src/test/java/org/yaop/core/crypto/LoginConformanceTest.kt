package org.yaop.core.crypto

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.yaop.core.crypto.vault.Login
import org.yaop.core.crypto.vault.Pairing
import java.io.File

/** Sign-in crypto (spec/auth.md) against spec/fixtures/auth/login.json, like Go and web. */
class LoginConformanceTest {

    private val root: File = generateSequence(File(".").absoluteFile) { it.parentFile }
        .first { File(it, "spec/fixtures/auth/login.json").exists() }
    private val f = JSONObject(File(root, "spec/fixtures/auth/login.json").readText())
    private val words = File(root, "spec/fixtures/crypto/bip39_english.txt").readLines().map { it.trim() }.filter { it.isNotEmpty() }

    private fun unhex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    private fun kdf(o: JSONObject) = Login.Kdf(o.getString("alg"), o.getInt("m"), o.getInt("t"), o.getInt("p"))

    @Test fun usernames() {
        val u = f.getJSONObject("username")
        val ok = u.getJSONArray("accepted")
        for (i in 0 until ok.length()) ok.getJSONObject(i).let { assertEquals(it.getString("out"), Login.normalizeUsername(it.getString("in"))) }
        val bad = u.getJSONArray("rejected")
        for (i in 0 until bad.length()) assertNull(bad.getString(i), Login.normalizeUsername(bad.getString(i)))
    }

    @Test fun passwordRule() {
        val r = f.getJSONObject("password_rule")
        val user = r.getString("username")
        val ok = r.getJSONArray("accepted")
        for (i in 0 until ok.length()) assertTrue(ok.getString(i), Login.passwordOk(ok.getString(i), user))
        val bad = r.getJSONArray("rejected")
        for (i in 0 until bad.length()) bad.getJSONObject(i).let { assertFalse(it.getString("why"), Login.passwordOk(it.getString("password"), user)) }
    }

    @Test fun passphrase() {
        val p = f.getJSONArray("passphrase")
        for (i in 0 until p.length()) p.getJSONObject(i).let { assertEquals(it.getString("passphrase"), Login.passphrase(unhex(it.getString("random")), words)) }
    }

    @Test fun kdfAndAuthKey() {
        val k = f.getJSONObject("kdf")
        val params = kdf(k.getJSONObject("params"))
        assertTrue(Login.kdfOk(params))
        val rejected = k.getJSONArray("rejected_params")
        for (i in 0 until rejected.length()) assertFalse(Login.kdfOk(kdf(rejected.getJSONObject(i))))
        val vectors = k.getJSONArray("vectors")
        for (i in 0 until vectors.length()) {
            val v = vectors.getJSONObject(i)
            val st = Login.stretch(v.getString("password"), unhex(k.getString("salt")), params)
            assertEquals(v.getString("stretched"), hex(st))
            assertEquals(v.getString("auth_key"), Login.authKey(st))
        }
    }

    @Test fun recoveryKeyAndTranscript() {
        val r = f.getJSONObject("recovery_key")
        assertEquals(r.getString("recovery_key"), Login.recoveryKey(unhex(r.getString("vk"))))
        val t = f.getJSONObject("transcript")
        val sharedN = Pairing.sharedSecret(unhex(t.getString("priv_n")), Pairing.decodePub(t.getString("pub_a_b64url"))!!)!!
        val sharedA = Pairing.sharedSecret(unhex(t.getString("priv_a")), Pairing.decodePub(t.getString("pub_n_b64url"))!!)!!
        assertEquals(t.getString("shared_hex"), hex(sharedN))
        assertEquals(t.getString("shared_hex"), hex(sharedA))
        assertEquals(t.getString("code"), Pairing.shortCode(sharedN))
        assertEquals(t.getString("enroll_key"), Pairing.enrollKey(sharedN))
        val env = Pairing.sealVk(sharedA, t.getString("login_id"), unhex(t.getString("vk")), t.getLong("key_epoch"), unhex(t.getString("nonce")))
        assertEquals(t.getString("envelope_v1_hex"), hex(env))
        assertEquals(t.getString("vk"), hex(Pairing.openVk(sharedN, t.getString("login_id"), env)!!.vk))
    }
}
