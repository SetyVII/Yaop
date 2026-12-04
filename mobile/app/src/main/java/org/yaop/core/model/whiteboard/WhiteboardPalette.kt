package org.yaop.core.model.whiteboard

/**
 * Color palette for the Whiteboard canvas elements (Cards, sticky notes, frames, ink).
 * Uses light paper-tinted surfaces paired with high-contrast dark ink text.
 */
object WhiteboardPalette {

    // 1. Card & Sticky Note Tints (Calibrated warm light surfaces for crisp dark ink text)
    const val STICKY_DARK = "#F4F2EE"   // warm stone neutral card
    const val STICKY_AMBER = "#FEF3C7"  // warm amber paper
    const val STICKY_COBALT = "#DBEAFE" // soft cobalt wash
    const val STICKY_ICE = "#E0F2FE"    // soft ice cyan wash
    const val STICKY_TEAL = "#CCFBF1"   // soft mint teal wash
    const val STICKY_LIME = "#ECFCCB"   // soft lime wash
    const val STICKY_PURPLE = "#F3E8FF" // soft lavender wash
    const val STICKY_RED = "#FFE4E6"    // soft rose wash

    // Aliases for compatibility
    const val STICKY_YELLOW = STICKY_AMBER
    const val STICKY_ORANGE = STICKY_AMBER
    const val STICKY_BLUE = STICKY_COBALT
    const val STICKY_GREEN = STICKY_LIME
    const val STICKY_ROSE = STICKY_RED

    val STICKY_COLORS = listOf(
        STICKY_DARK,
        STICKY_COBALT,
        STICKY_ICE,
        STICKY_TEAL,
        STICKY_LIME,
        STICKY_AMBER,
        STICKY_PURPLE,
        STICKY_RED,
    )

    // 2. Sections / Frames (Soft light containers rendered translucent over the canvas)
    const val SECTION_SLATE = "#E7E5E4"  // warm stone frame
    const val SECTION_COBALT = "#BFDBFE" // cobalt frame
    const val SECTION_TEAL = "#99F6E4"   // teal frame
    const val SECTION_LIME = "#D9F99D"   // lime frame
    const val SECTION_AMBER = "#FDE68A"  // amber frame
    const val SECTION_PURPLE = "#E9D5FF" // purple frame

    // Aliases for compatibility
    const val SECTION_INDIGO = SECTION_COBALT
    const val SECTION_EMERALD = SECTION_TEAL
    const val SECTION_CYAN = SECTION_TEAL

    val SECTION_COLORS = listOf(
        SECTION_SLATE,
        SECTION_COBALT,
        SECTION_TEAL,
        SECTION_LIME,
        SECTION_AMBER,
        SECTION_PURPLE,
    )

    // 3. Drawing Ink (High-contrast charcoal + 10 semantic content colors + grey)
    const val INK_WHITE = "#0C0A09"      // ColorTextPrimary (charcoal ink on light canvas)
    const val INK_COBALT = "#3E58EB"     // ColorCobalt
    const val INK_ICE_BLUE = "#2AA7EE"   // ColorIce
    const val INK_TEAL = "#0FC8BA"       // ColorTeal
    const val INK_LIME = "#5DD400"       // ColorLime
    const val INK_YELLOW = "#ECD91B"     // ColorYellow
    const val INK_ORANGE = "#FFB522"     // ColorOrange
    const val INK_CORAL = "#F55522"      // ColorRed
    const val INK_PURPLE = "#AB50CC"     // ColorPurple
    const val INK_PINK = "#E51CA0"       // ColorPink
    const val INK_GREY = "#8E8E93"       // ColorGrey

    val INK_COLORS = listOf(
        INK_WHITE,
        INK_COBALT,
        INK_ICE_BLUE,
        INK_TEAL,
        INK_LIME,
        INK_YELLOW,
        INK_ORANGE,
        INK_CORAL,
        INK_PURPLE,
        INK_PINK,
        INK_GREY,
    )

    // 4. Highlighter Colors (Muted translucent washes)
    const val HIGHLIGHTER_YELLOW = "#ECD91B"
    const val HIGHLIGHTER_LIME = "#5DD400"
    const val HIGHLIGHTER_ICE = "#2AA7EE"
    const val HIGHLIGHTER_ORANGE = "#FFB522"
    const val HIGHLIGHTER_PINK = "#E51CA0"

    // Aliases
    const val HIGHLIGHTER_GREEN = HIGHLIGHTER_LIME
    const val HIGHLIGHTER_CYAN = HIGHLIGHTER_ICE

    val HIGHLIGHTER_COLORS = listOf(
        HIGHLIGHTER_YELLOW,
        HIGHLIGHTER_LIME,
        HIGHLIGHTER_ICE,
        HIGHLIGHTER_ORANGE,
        HIGHLIGHTER_PINK,
    )
}
