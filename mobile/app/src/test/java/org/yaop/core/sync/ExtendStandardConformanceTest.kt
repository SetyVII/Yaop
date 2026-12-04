package org.yaop.core.sync

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.PropertyDefinition
import org.yaop.core.model.PropertyKind
import org.yaop.core.model.SelectOption
import org.yaop.core.model.StandardTypes
import java.io.File

/** spec/fixtures/types/extend_standard.json: a synced type extends a standard one (spec/types.md rule 5). */
class ExtendStandardConformanceTest {
    private fun fixture(): JSONObject = JSONObject(
        sequenceOf("../../spec/fixtures", "../spec/fixtures", "spec/fixtures")
            .map { File(it, "types/extend_standard.json") }.first { it.isFile }.readText(),
    )

    @Test
    fun extendsLikeEveryClient() {
        val cases = fixture().getJSONArray("cases")
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val name = c.getString("name")
            val want = c.getJSONObject("expect")
            val synced = SyncContractCodec.typeFromWireJson(c.getJSONObject("synced"))
            val got = StandardTypes.extend(c.getString("type_id"), synced.defaultProperties)
            val keys = want.getJSONArray("keys")
            assertEquals(name, (0 until keys.length()).map { keys.getString(it) }, got.map { it.id })
            val kinds = want.getJSONObject("kinds")
            val options = want.getJSONObject("options")
            for (p in got) {
                if (kinds.has(p.id)) {
                    assertEquals("$name ${p.id}", kinds.getString(p.id), JSONObject(SyncContractCodec.propertyDefToWire(p).toString()).getString("kind"))
                }
                if (options.has(p.id)) {
                    val ids = options.getJSONArray(p.id)
                    assertEquals("$name ${p.id}", (0 until ids.length()).map { ids.getString(it) }, p.options.map { it.id })
                }
            }
        }
    }

    private val isbn = PropertyDefinition(id = "isbn", name = "ISBN", kind = PropertyKind.RICH_TEXT)

    @Test
    fun addingToAStandardTypeWritesAnOpWithOnlyTheNewKey() {
        val book = DefaultTypes.ALL.first { it.id == "book" }
        val next = SyncContractCodec.addPropertyToType(book, isbn, isStandard = true)
        assertEquals("isbn", next.defaultProperties.last().id)
        val op = SyncContractCodec.typeToWireJson(next)
        val props = op.getJSONArray("properties")
        assertEquals(1, props.length())
        assertEquals("isbn", props.getJSONObject(0).getString("key"))
        assertEquals(next, SyncContractCodec.addPropertyToType(next, isbn, isStandard = true))
    }

    @Test
    fun addingToASyncedTypeKeepsTheRestOfItsOp() {
        val synced = SyncContractCodec.typeFromWireJson(
            JSONObject("""{"id":"custom_film","name":"Película","x_future":{"kept":true},"properties":[{"key":"year","name":"Año","kind":"number"}]}"""),
        )
        val op = SyncContractCodec.typeToWireJson(SyncContractCodec.addPropertyToType(synced, isbn, isStandard = false))
        assertTrue(op.has("x_future"))
        val props = op.getJSONArray("properties")
        assertEquals(listOf("year", "isbn"), (0 until props.length()).map { props.getJSONObject(it).getString("key") })
    }

    @Test
    fun optionColoursArePaletteNames() {
        val def = PropertyDefinition(
            id = "diet", name = "Dieta", kind = PropertyKind.SELECT,
            options = listOf(SelectOption(id = "veg", label = "Veg", colorHex = "#15803D")),
        )
        val wire = SyncContractCodec.propertyDefToWire(def)
        assertEquals("green", wire.getJSONArray("options").getJSONObject(0).getString("color"))
        assertEquals("#15803D", SyncContractCodec.propertyDefFromWire(wire)!!.options.single().colorHex)
    }

    @Test
    fun objectsNoLongerCarryPropertyDefinitions() {
        val obj = org.yaop.core.model.PkmObject(id = "o1", typeId = "book", customPropertyDefs = listOf(isbn))
        assertTrue(!SyncContractCodec.toServerJson(obj).has("custom_property_defs"))
    }
}
