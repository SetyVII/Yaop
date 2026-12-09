package org.yaop.ui.editor

import androidx.compose.material.icons.filled.Code
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.yaop.R
import org.yaop.core.model.Block

/** Which specialized toolbar context applies to the currently focused block. */
enum class EditorToolbarContext {
    TEXT,
    MATH,
    CODE,
    TABLE,
    ;

    companion object {
        fun forBlock(block: Block?): EditorToolbarContext = when (block) {
            is Block.Math -> MATH
            is Block.Code -> CODE
            is Block.Table -> TABLE
            else -> TEXT
        }
    }
}

/**
 * Dynamic Island single-row toolbar modes.
 */
enum class EditorToolbarMode {
    NORMAL,
    FORMAT,
    COLOR,
    RESULTS_MENTION,
    CREATE_OBJECT_AS,
    RESULTS_TAG,
    BLOCK_TYPE,
    CODE,
    MATH,
    TABLE,
    SELECTION,
    PASTE_URL,
    NOTICE,
}

/**
 * Pattern C: Keyboard-replacement panels that occupy the exact height of the software keyboard.
 */
enum class EditorKeyboardPanelType {
    NONE,
    BLOCKS,
    CALENDAR,
    AUDIO,
}

/** Logical grouping used by the overflow sheet. */
enum class EditorToolbarSection {
    STYLE,
    LISTS,
    OBJECTS,
    BLOCKS,
    MATH,
    CODE,
    TABLE,
}

data class EditorToolbarAction(
    val id: String,
    val title: String,
    val icon: ImageVector? = null,
    val glyph: String? = null,
    val section: EditorToolbarSection = EditorToolbarSection.STYLE,
    val primary: Boolean = false,
    val tint: Color? = null,
    val onClick: () -> Unit = {},
    val isActive: Boolean = false,
    val submenu: List<EditorToolbarAction>? = null,
)

data class EditorToolbarCallbacks(
    val onOutdent: () -> Unit = {},
    val onToggleHeading: () -> Unit = {},
    val onToggleTodo: () -> Unit = {},
    val onToggleQuote: () -> Unit = {},
    val onToggleCodeBlock: () -> Unit = {},
    val onToggleBulletList: () -> Unit = {},
    val onToggleNumberedList: () -> Unit = {},
    val onToggleAlphabeticList: () -> Unit = {},
    val onToggleRomanList: () -> Unit = {},
    val onIndent: () -> Unit = {},
    val onInsertLineBreak: () -> Unit = {},
    val onToggleFormat: (tokenId: String, prefix: String, suffix: String) -> Unit = { _, _, _ -> },
    val onOpenSlash: () -> Unit = {},
    val onOpenMention: () -> Unit = {},
    val onOpenTag: () -> Unit = {},
    val onOpenCalendar: () -> Unit = {},
    val onOpenLinkPicker: () -> Unit = {},
    val onOpenBlockTypeMode: () -> Unit = {},
    val onOpenFormatMode: () -> Unit = {},
    val onOpenColorMode: () -> Unit = {},
    val onUndo: () -> Unit = {},
    val onRedo: () -> Unit = {},
    val canUndo: Boolean = false,
    val canRedo: Boolean = false,
    val onExitSpecialBlock: () -> Unit = {},
    val onInsertMathSnippet: (String) -> Unit = {},
    val onInsertCodeSnippet: (String) -> Unit = {},
    val onCopyCode: () -> Unit = {},
    val onTableAddColumn: () -> Unit = {},
    val onTableAddRow: () -> Unit = {},
    val onTableDeleteColumn: () -> Unit = {},
    val onTableDeleteRow: () -> Unit = {},
    val onTableAlign: (String) -> Unit = {},
    val onTableClear: () -> Unit = {},
)

internal data class EditorToolbarStrings(
    val heading: String,
    val bullet: String,
    val numbered: String,
    val alphabetic: String,
    val roman: String,
    val todo: String,
    val quote: String,
    val bold: String,
    val italic: String,
    val underline: String,
    val inlineCode: String,
    val codeBlock: String,
    val strike: String,
    val highlight: String,
    val colorMenu: String,
    val link: String,
    val insertDate: String,
    val insertBlock: String,
    val mention: String,
    val tag: String,
    val wikilink: String,
    val undo: String,
    val redo: String,
    val exitBlock: String,
    val mathFraction: String,
    val mathExponent: String,
    val mathSubscript: String,
    val mathSqrt: String,
    val mathSum: String,
    val mathIntegral: String,
    val mathPi: String,
    val mathInfinity: String,
    val codeIndent: String,
    val codeBraces: String,
    val codeParens: String,
    val codeBrackets: String,
    val codeQuotes: String,
    val codeArrow: String,
    val copyCode: String,
    val tableAddCol: String,
    val tableAddRow: String,
    val tableDelCol: String,
    val tableDelRow: String,
    val tableAlignLeft: String,
    val tableAlignCenter: String,
    val tableAlignRight: String,
    val tableClear: String,
    val indent: String,
    val outdent: String,
    val lineBreak: String,
    val overflowTitle: String,
    val hideKeyboard: String,
)

@Composable
internal fun editorToolbarStrings(): EditorToolbarStrings = EditorToolbarStrings(
    heading = stringResource(R.string.kb_action_toggle_heading),
    bullet = stringResource(R.string.action_bullet_list),
    numbered = stringResource(R.string.action_numbered_list),
    alphabetic = stringResource(R.string.block_type_alphabetic),
    roman = stringResource(R.string.action_roman_list),
    todo = stringResource(R.string.kb_action_toggle_todo),
    quote = stringResource(R.string.kb_action_toggle_quote),
    bold = stringResource(R.string.action_bold),
    italic = stringResource(R.string.action_italic),
    underline = stringResource(R.string.action_underline),
    inlineCode = stringResource(R.string.action_inline_code),
    codeBlock = stringResource(R.string.block_type_code),
    strike = stringResource(R.string.action_strikethrough),
    highlight = stringResource(R.string.action_highlight),
    colorMenu = stringResource(R.string.action_color_menu),
    link = stringResource(R.string.action_link),
    insertDate = stringResource(R.string.action_insert_date),
    insertBlock = stringResource(R.string.kb_action_insert_block),
    mention = stringResource(R.string.kb_action_mention_object),
    tag = stringResource(R.string.kb_action_tag),
    wikilink = stringResource(R.string.action_wikilink),
    undo = stringResource(R.string.action_undo),
    redo = stringResource(R.string.action_redo),
    exitBlock = stringResource(R.string.action_exit_block),
    mathFraction = stringResource(R.string.math_fraction),
    mathExponent = stringResource(R.string.math_exponent),
    mathSubscript = stringResource(R.string.math_subscript),
    mathSqrt = stringResource(R.string.math_sqrt),
    mathSum = stringResource(R.string.math_sum),
    mathIntegral = stringResource(R.string.math_integral),
    mathPi = stringResource(R.string.math_pi),
    mathInfinity = stringResource(R.string.math_infinity),
    codeIndent = stringResource(R.string.code_indent),
    codeBraces = stringResource(R.string.code_curly_braces),
    codeParens = stringResource(R.string.code_parentheses),
    codeBrackets = stringResource(R.string.code_brackets),
    codeQuotes = stringResource(R.string.code_quotes),
    codeArrow = stringResource(R.string.code_arrow),
    copyCode = stringResource(R.string.copy_code),
    tableAddCol = stringResource(R.string.table_add_col),
    tableAddRow = stringResource(R.string.table_add_row),
    tableDelCol = stringResource(R.string.table_del_col),
    tableDelRow = stringResource(R.string.table_del_row),
    tableAlignLeft = stringResource(R.string.table_align_left),
    tableAlignCenter = stringResource(R.string.table_align_center),
    tableAlignRight = stringResource(R.string.table_align_right),
    tableClear = stringResource(R.string.action_clear_table),
    indent = stringResource(R.string.kb_action_indent),
    outdent = stringResource(R.string.kb_action_outdent),
    lineBreak = stringResource(R.string.action_line_break),
    overflowTitle = stringResource(R.string.toolbar_overflow),
    hideKeyboard = stringResource(R.string.kb_action_hide_keyboard),
)

/**
 * Mutable publisher shared between the editor and the host screen.
 * Supports both declarative [EditorToolbarAction] lists and Dynamic Island modes + Pattern C panels.
 */
@Stable
class EditorToolbarController internal constructor() {
    var visible by mutableStateOf(false)
        internal set
    var forceVisibleWithoutIme by mutableStateOf(false)
        internal set
    var context by mutableStateOf(EditorToolbarContext.TEXT)
        internal set
    var mode by mutableStateOf(EditorToolbarMode.NORMAL)
        internal set
    var actions by mutableStateOf<List<EditorToolbarAction>>(emptyList())
        internal set
    var dynamicRowContent by mutableStateOf<(@Composable () -> Unit)?>(null)
        internal set
    var panelType by mutableStateOf(EditorKeyboardPanelType.NONE)
        internal set
    var panelContent by mutableStateOf<(@Composable (Dp) -> Unit)?>(null)
        internal set
    var lastImeHeightDp by mutableStateOf(280.dp)
        internal set
    var endEditingRequests by mutableIntStateOf(0)
        private set

    /** Closes the toolbar and asks the editor to drop its focus, panel and selection ("Done"). */
    fun endEditing() {
        endEditingRequests++
        clear()
    }

    fun publish(
        context: EditorToolbarContext,
        actions: List<EditorToolbarAction>,
        mode: EditorToolbarMode = EditorToolbarMode.NORMAL,
        forceVisibleWithoutIme: Boolean = false,
        dynamicRowContent: (@Composable () -> Unit)? = null,
        panelType: EditorKeyboardPanelType = EditorKeyboardPanelType.NONE,
        panelContent: (@Composable (Dp) -> Unit)? = null,
    ) {
        if (this.context != context) this.context = context
        if (this.actions != actions) this.actions = actions
        if (this.mode != mode) this.mode = mode
        if (this.forceVisibleWithoutIme != forceVisibleWithoutIme) this.forceVisibleWithoutIme = forceVisibleWithoutIme
        if (this.dynamicRowContent !== dynamicRowContent) this.dynamicRowContent = dynamicRowContent
        if (this.panelType != panelType) this.panelType = panelType
        if (this.panelContent !== panelContent) this.panelContent = panelContent
        if (!visible) visible = true
    }

    fun clear() {
        if (!visible && actions.isEmpty() && !forceVisibleWithoutIme && panelType == EditorKeyboardPanelType.NONE) return
        visible = false
        forceVisibleWithoutIme = false
        actions = emptyList()
        context = EditorToolbarContext.TEXT
        mode = EditorToolbarMode.NORMAL
        dynamicRowContent = null
        panelType = EditorKeyboardPanelType.NONE
        panelContent = null
    }
}

@Composable
fun rememberEditorToolbarController(): EditorToolbarController = remember { EditorToolbarController() }

val LocalEditorToolbarController = compositionLocalOf<EditorToolbarController?> { null }
