package org.yaop.ui.theme

import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

/**
 * ElevenLabs-inspired Design System Color Tokens (`docs/design/yaop-elevenlabs.figcraft`,
 * matching `web/src/styles/tokens.css`). Warm white canvas, deep warm ink, subtle stone surfaces,
 * and 10 calibrated pastel/ink semantic colors.
 */
object TypePalette {
    // 1. UI Surface Variables (warm ElevenLabs light palette)
    val ColorBgPrimary = Color(0xFFFFFFFF)              // --bg-canvas
    val ColorBgSecondary = Color(0xFFF5F4F1)            // --bg-subtle (sheets, toolbars, panels)
    val ColorBgModal = Color(0xFFFFFFFF)                // --bg-elevated (cards, elevated pills)
    val ColorBgNavigation = Color(0xFFFAFAFA)           // --bg-sidebar (bottom dock & bars)

    val ColorShapeHighlightLight = Color(0x0D0C0A09)    // 5% warm ink wash
    val ColorShapeHighlightMedium = Color(0xFFE7E5E4)   // --border (1dp borders)
    val ColorShapeHighlightHeavy = Color(0xFFD6D3D1)    // --border-strong (active pill, focus border)

    val ColorTextPrimary = Color(0xFF0C0A09)            // --ink-primary
    val ColorTextSecondary = Color(0xFF57534E)          // --ink-secondary (metadata, icons)
    val ColorTextTertiary = Color(0xFF78716C)           // --ink-muted (placeholders, hints)

    val ColorControlAccent = Color(0xFF0C0A09)          // --cta-bg (primary button fill)
    val ColorControlAccentSubtle = Color(0xFFEFECE7)    // --bg-active (active container tint)
    val ColorControlActive = Color(0xFF1D4ED8)          // --pal-blue-ink
    val ColorControlInactive = Color(0xFF78716C)        // --ink-muted

    // 2. 10 Content & Semantic Ink Colors (matching `web/src/styles/tokens.css`)
    val ColorYellow = Color(0xFFA16207)                 // --pal-yellow-ink
    val ColorOrange = Color(0xFFC2410C)                 // --pal-orange-ink
    val ColorRed = Color(0xFFB91C1C)                    // --pal-red-ink
    val ColorPink = Color(0xFFBE185D)                   // --pal-pink-ink
    val ColorPurple = Color(0xFF6D28D9)                 // --pal-purple-ink
    val ColorCobalt = Color(0xFF1D4ED8)                 // --pal-blue-ink
    val ColorIce = Color(0xFF0E7490)                    // --pal-cyan-ink
    val ColorTeal = Color(0xFF0F766E)                   // --pal-teal-ink
    val ColorLime = Color(0xFF15803D)                   // --pal-green-ink
    val ColorGrey = Color(0xFF57534E)                   // --pal-gray-ink

    // 3. Inline text foregrounds (crisp contrast on warm white canvas)
    val TextYellow = Color(0xFFA16207)
    val TextOrange = Color(0xFFC2410C)
    val TextRed = Color(0xFFB91C1C)
    val TextPink = Color(0xFFBE185D)
    val TextPurple = Color(0xFF6D28D9)
    val TextCobalt = Color(0xFF1D4ED8)
    val TextIce = Color(0xFF0E7490)
    val TextTeal = Color(0xFF0F766E)
    val TextLime = Color(0xFF15803D)
    val TextGrey = Color(0xFF57534E)

    // Inline background highlights (pastel washes from `tokens.css`)
    val HighlightYellow = Color(0xFFFEF3C7)
    val HighlightOrange = Color(0xFFFFEDD5)
    val HighlightRed = Color(0xFFFEE2E2)
    val HighlightPink = Color(0xFFFCE7F3)
    val HighlightPurple = Color(0xFFEDE9FE)
    val HighlightCobalt = Color(0xFFDBEAFE)
    val HighlightIce = Color(0xFFCFFAFE)
    val HighlightTeal = Color(0xFFCCFBF1)
    val HighlightLime = Color(0xFFDCFCE7)
    val HighlightGrey = Color(0xFFF1F0EE)

    // Whole-block background tints (soft pastel washes for colored blocks/callouts)
    val BlockYellow = Color(0x99FEF3C7)
    val BlockOrange = Color(0x99FFEDD5)
    val BlockRed = Color(0x99FEE2E2)
    val BlockPink = Color(0x99FCE7F3)
    val BlockPurple = Color(0x99EDE9FE)
    val BlockCobalt = Color(0x99DBEAFE)
    val BlockIce = Color(0x99CFFAFE)
    val BlockTeal = Color(0x99CCFBF1)
    val BlockLime = Color(0x99DCFCE7)
    val BlockGrey = Color(0xFFF5F4F1)
}

object AppColors {
    // ElevenLabs Light Theme Palette mapped to Design System Tokens
    val Background = TypePalette.ColorBgPrimary               // #FFFFFF primary canvas
    val Surface = TypePalette.ColorBgSecondary                // #F5F4F1 subtle cards & grouped blocks
    val SurfaceSolid = TypePalette.ColorBgNavigation          // #FAFAFA sheets & panels
    val SurfaceElevated = TypePalette.ColorBgModal            // #FFFFFF dialogs, elevated pills, slash popup
    val NavigationBar = TypePalette.ColorBgNavigation         // #FAFAFA dock & bottom bar
    val BorderSubtle = TypePalette.ColorShapeHighlightMedium  // #E7E5E4 discrete 1dp separators & outlines
    val BorderHover = TypePalette.ColorShapeHighlightHeavy    // #D6D3D1 focused borders
    val Hover = TypePalette.ColorShapeHighlightLight          // Row hover & touch feedback
    val Selection = TypePalette.ColorControlAccentSubtle      // #EFECE7 active item background

    // Typography Colors
    val TextPrimary = TypePalette.ColorTextPrimary            // #0C0A09 main readable content
    val TextSecondary = TypePalette.ColorTextSecondary        // #57534E metadata, icons, subtle helpers
    val TextTertiary = TypePalette.ColorTextTertiary          // #78716C placeholder text, disabled hints

    // Accent & Semantic Highlights
    val Accent = TypePalette.ColorControlAccent               // #0C0A09 primary control accent
    val AccentSubtle = TypePalette.ColorControlAccentSubtle   // #EFECE7 active chip background tint
    val Success = Color(0xFF047857)                           // --ok (done status, online dot)
    val Warning = TypePalette.ColorOrange                     // --pal-orange-ink
    val Danger = Color(0xFFDC2626)                            // --danger
    val Ice = TypePalette.ColorCobalt                         // #1D4ED8 mentions, links, active indicators
    val AccentInk = Color(0xFFFFFFFF)                         // --cta-fg (white text on dark #0C0A09 button)
    val Violet = TypePalette.ColorPurple                      // #6D28D9 pinned tag

    // Formatting & Code
    val CodeBackground = Color(0xFFF5F4F1)                    // warm stone code block
    val CalloutBackground = Color(0xFFF5F4F1)                 // subtle stone callout
    val CalloutBorder = Color(0xFFE7E5E4)                     // warm 1dp callout border
    val KeyboardBar = Color(0xFFFAFAFA)                       // editor keyboard bar
    val KeyboardBarBorder = TypePalette.ColorShapeHighlightMedium
}

/** App background: clean warm ElevenLabs white-to-alabaster canvas (no blue gradient). */
object AppBackgroundBrush {
    val Background: Brush = Brush.verticalGradient(
        listOf(Color(0xFFFFFFFF), Color(0xFFFAFAFA)),
    )
}

/** One ElevenLabs accent colour per base object type; types without one use [AppColors.Ice]. */
object AppTypeColors {
    private val byType = mapOf(
        "note" to Color(0xFF475569),
        "book" to Color(0xFF6D28D9),
        "person" to Color(0xFFDB2777),
        "weblink" to Color(0xFF0F766E),
        "web" to Color(0xFF0F766E),
        "image" to Color(0xFFE11D48),
        "daily" to Color(0xFF0284C7),
        "journal" to Color(0xFF0284C7),
        "tag" to Color(0xFF059669),
        "project" to Color(0xFFEA580C),
        "task" to Color(0xFFEA580C),
        "habit" to Color(0xFF047857),
        "audio" to Color(0xFF9333EA),
        "pdf" to Color(0xFF334155),
    )
    fun of(typeId: String?): Color = byType[typeId] ?: AppColors.Ice
}
