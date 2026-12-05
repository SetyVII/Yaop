package org.yaop.ui.tutorial

import android.content.Context
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.core.model.DefaultTypes
import org.yaop.core.model.InlineSpan
import org.yaop.core.model.PkmObject
import org.yaop.core.model.PropertyValue
import org.yaop.core.repository.PkmRepository

/**
 * Creates the three objects the tour points at: a pinned text, a canvas and a saved web page.
 * Idempotent: an id that already exists is left as it is (docs/tutorial.md §4).
 */
object TourSeed {
    private const val WEB_URL = "https://www.inkandswitch.com/local-first/"
    private const val WEB_DOMAIN = "inkandswitch.com"

    suspend fun seed(context: Context, repository: PkmRepository) {
        val s = { id: Int -> context.getString(id) }
        if (repository.getObject(TourIds.WELCOME) == null) {
            repository.saveObject(
                PkmObject(
                    id = TourIds.WELCOME,
                    typeId = DefaultTypes.NOTE.id,
                    title = text(s(R.string.tour_seed_welcome_title)),
                    icon = DefaultTypes.NOTE.icon,
                    isPinned = true,
                    blocks = listOf(
                        Block.Paragraph(TourIds.WELCOME_FIRST_BLOCK, text(s(R.string.tour_seed_welcome_p1))),
                        Block.Paragraph("tut.welcome.p2", text(s(R.string.tour_seed_welcome_p2))),
                    ),
                ),
            )
        }
        if (repository.getObject(TourIds.CANVAS) == null) {
            repository.saveObject(
                PkmObject(
                    id = TourIds.CANVAS,
                    typeId = DefaultTypes.WHITEBOARD.id,
                    title = text(s(R.string.tour_seed_canvas_title)),
                    icon = DefaultTypes.WHITEBOARD.icon,
                ),
            )
        }
        if (repository.getObject(TourIds.WEB) == null) {
            val title = s(R.string.tour_seed_web_title)
            repository.saveObject(
                PkmObject(
                    id = TourIds.WEB,
                    typeId = DefaultTypes.WEBLINK.id,
                    title = text(title),
                    icon = DefaultTypes.WEBLINK.icon,
                    properties = mapOf(
                        "url" to PropertyValue.Url(WEB_URL),
                        "site_name" to PropertyValue.RichText(text(WEB_DOMAIN)),
                        // Already reviewed: a sample must not wait in the inbox.
                        "reviewed" to PropertyValue.Checkbox(true),
                        "is_bookmark" to PropertyValue.Checkbox(false),
                    ),
                    // A titled bookmark renders offline: the card never fetches a preview.
                    blocks = listOf(
                        Block.Bookmark(
                            id = "tut.web.bookmark",
                            url = WEB_URL,
                            title = title,
                            description = s(R.string.tour_seed_web_desc),
                            domain = WEB_DOMAIN,
                            targetObjectId = TourIds.WEB,
                        ),
                        Block.Paragraph("tut.web.p1"),
                    ),
                ),
            )
        }
    }

    private fun text(value: String) = listOf<InlineSpan>(InlineSpan.Text(value))
}
