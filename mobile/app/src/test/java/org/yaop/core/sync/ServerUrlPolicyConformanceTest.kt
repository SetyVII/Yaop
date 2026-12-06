package org.yaop.core.sync

import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** spec/fixtures/sync/server_url.json: the same server URLs accepted on every client. */
class ServerUrlPolicyConformanceTest {
    private val fx = JSONObject(
        sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures").map { File(it, "sync/server_url.json") }
            .first { it.isFile }.readText(),
    )

    @Test
    fun acceptedAndRefused() {
        val accepted = fx.getJSONArray("accepted")
        for (i in 0 until accepted.length()) assertTrue(accepted.getString(i), ServerUrlPolicy.ok(accepted.getString(i)))
        val refused = fx.getJSONArray("refused")
        for (i in 0 until refused.length()) assertFalse(refused.getString(i), ServerUrlPolicy.ok(refused.getString(i)))
    }
}
