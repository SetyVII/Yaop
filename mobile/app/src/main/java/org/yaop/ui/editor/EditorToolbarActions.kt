package org.yaop.ui.editor

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.FormatAlignLeft
import androidx.compose.material.icons.automirrored.filled.FormatAlignRight
import androidx.compose.material.icons.automirrored.filled.FormatIndentDecrease
import androidx.compose.material.icons.automirrored.filled.FormatIndentIncrease
import androidx.compose.material.icons.automirrored.filled.FormatListBulleted
import androidx.compose.material.icons.automirrored.filled.KeyboardReturn
import androidx.compose.material.icons.automirrored.filled.Label
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AlternateEmail
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.FormatAlignCenter
import androidx.compose.material.icons.filled.FormatBold
import androidx.compose.material.icons.filled.FormatColorFill
import androidx.compose.material.icons.filled.FormatItalic
import androidx.compose.material.icons.filled.FormatListNumbered
import androidx.compose.material.icons.filled.FormatQuote
import androidx.compose.material.icons.filled.FormatStrikethrough
import androidx.compose.material.icons.filled.FormatUnderlined
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Palette
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import org.yaop.core.model.BlockTypeKeys
import org.yaop.ui.theme.AppColors

/** Declarative toolbar content for the given context. */
internal fun buildEditorToolbarActions(
    context: EditorToolbarContext,
    strings: EditorToolbarStrings,
    callbacks: EditorToolbarCallbacks,
    activeTokenIds: Set<String> = emptySet(),
): List<EditorToolbarAction> = when (context) {
    EditorToolbarContext.TEXT -> buildList {
        add(
            EditorToolbarAction(
                id = "insert_block",
                title = strings.insertBlock,
                icon = Icons.Filled.Add,
                section = EditorToolbarSection.BLOCKS,
                primary = true,
                tint = AppColors.Accent,
                onClick = callbacks.onOpenSlash,
            ),
        )
        add(
            EditorToolbarAction(
                id = "block_type",
                title = strings.heading,
                glyph = "¶",
                section = EditorToolbarSection.BLOCKS,
                primary = true,
                onClick = callbacks.onOpenBlockTypeMode,
            ),
        )
        add(
            EditorToolbarAction(
                id = "format_mode",
                title = strings.bold,
                glyph = "Aa",
                section = EditorToolbarSection.STYLE,
                primary = true,
                isActive = activeTokenIds.intersect(listOf("bold", "italic", "underline", "strike", "inline_code", "highlight")).isNotEmpty(),
                onClick = callbacks.onOpenFormatMode,
            ),
        )
        add(
            EditorToolbarAction(
                id = "mention",
                title = strings.mention,
                icon = Icons.Filled.AlternateEmail,
                section = EditorToolbarSection.OBJECTS,
                primary = true,
                tint = AppColors.Accent,
                onClick = callbacks.onOpenMention,
            ),
        )
        add(
            EditorToolbarAction(
                id = "tag",
                title = strings.tag,
                icon = Icons.AutoMirrored.Filled.Label,
                section = EditorToolbarSection.OBJECTS,
                primary = true,
                tint = AppColors.Accent,
                onClick = callbacks.onOpenTag,
            ),
        )
        add(
            EditorToolbarAction(
                id = "date",
                title = strings.insertDate,
                icon = Icons.Filled.CalendarMonth,
                section = EditorToolbarSection.OBJECTS,
                primary = true,
                tint = AppColors.Accent,
                onClick = callbacks.onOpenCalendar,
            ),
        )
        add(
            EditorToolbarAction(
                id = "list",
                title = strings.bullet,
                icon = Icons.AutoMirrored.Filled.FormatListBulleted,
                section = EditorToolbarSection.LISTS,
                primary = true,
                isActive = activeTokenIds.intersect(listOf(BlockTypeKeys.BULLET, BlockTypeKeys.NUMBERED, BlockTypeKeys.ALPHABETIC, BlockTypeKeys.ROMAN)).isNotEmpty(),
                submenu = listOf(
                    EditorToolbarAction(
                        id = BlockTypeKeys.BULLET,
                        title = strings.bullet,
                        icon = Icons.AutoMirrored.Filled.FormatListBulleted,
                        section = EditorToolbarSection.LISTS,
                        isActive = BlockTypeKeys.BULLET in activeTokenIds,
                        onClick = callbacks.onToggleBulletList,
                    ),
                    EditorToolbarAction(
                        id = BlockTypeKeys.NUMBERED,
                        title = strings.numbered,
                        icon = Icons.Filled.FormatListNumbered,
                        section = EditorToolbarSection.LISTS,
                        isActive = BlockTypeKeys.NUMBERED in activeTokenIds,
                        onClick = callbacks.onToggleNumberedList,
                    ),
                    EditorToolbarAction(
                        id = BlockTypeKeys.ALPHABETIC,
                        title = strings.alphabetic,
                        glyph = "a.",
                        section = EditorToolbarSection.LISTS,
                        isActive = BlockTypeKeys.ALPHABETIC in activeTokenIds,
                        onClick = callbacks.onToggleAlphabeticList,
                    ),
                    EditorToolbarAction(
                        id = BlockTypeKeys.ROMAN,
                        title = strings.roman,
                        glyph = "Ⅰ.",
                        section = EditorToolbarSection.LISTS,
                        isActive = BlockTypeKeys.ROMAN in activeTokenIds,
                        onClick = callbacks.onToggleRomanList,
                    ),
                ),
                onClick = callbacks.onToggleBulletList,
            ),
        )
        add(
            EditorToolbarAction(
                id = BlockTypeKeys.TODO,
                title = strings.todo,
                icon = Icons.Filled.CheckCircle,
                section = EditorToolbarSection.LISTS,
                primary = true,
                isActive = BlockTypeKeys.TODO in activeTokenIds,
                onClick = callbacks.onToggleTodo,
            ),
        )
        add(
            EditorToolbarAction(
                id = "line_break",
                title = strings.lineBreak,
                icon = Icons.AutoMirrored.Filled.KeyboardReturn,
                section = EditorToolbarSection.STYLE,
                primary = true,
                tint = AppColors.Accent,
                onClick = callbacks.onInsertLineBreak,
            ),
        )
        add(
            EditorToolbarAction(
                id = "indent",
                title = strings.indent,
                icon = Icons.AutoMirrored.Filled.FormatIndentIncrease,
                section = EditorToolbarSection.LISTS,
                primary = true,
                onClick = callbacks.onIndent,
            ),
        )
        add(
            EditorToolbarAction(
                id = "outdent",
                title = strings.outdent,
                icon = Icons.AutoMirrored.Filled.FormatIndentDecrease,
                section = EditorToolbarSection.LISTS,
                primary = true,
                onClick = callbacks.onOutdent,
            ),
        )
        add(
            EditorToolbarAction(
                id = "undo",
                title = strings.undo,
                icon = Icons.AutoMirrored.Filled.Undo,
                section = EditorToolbarSection.STYLE,
                primary = true,
                tint = if (callbacks.canUndo) AppColors.TextPrimary else AppColors.TextTertiary,
                onClick = callbacks.onUndo,
            ),
        )
        add(
            EditorToolbarAction(
                id = "redo",
                title = strings.redo,
                icon = Icons.AutoMirrored.Filled.Redo,
                section = EditorToolbarSection.STYLE,
                primary = true,
                tint = if (callbacks.canRedo) AppColors.TextPrimary else AppColors.TextTertiary,
                onClick = callbacks.onRedo,
            ),
        )
        add(
            EditorToolbarAction(
                id = "bold",
                title = strings.bold,
                icon = Icons.Filled.FormatBold,
                section = EditorToolbarSection.STYLE,
                primary = false,
                isActive = "bold" in activeTokenIds,
                onClick = { callbacks.onToggleFormat("bold", "**", "**") },
            ),
        )
        add(
            EditorToolbarAction(
                id = "italic",
                title = strings.italic,
                icon = Icons.Filled.FormatItalic,
                section = EditorToolbarSection.STYLE,
                primary = false,
                isActive = "italic" in activeTokenIds,
                onClick = { callbacks.onToggleFormat("italic", "*", "*") },
            ),
        )
        add(
            EditorToolbarAction(
                id = "underline",
                title = strings.underline,
                icon = Icons.Filled.FormatUnderlined,
                section = EditorToolbarSection.STYLE,
                primary = false,
                isActive = "underline" in activeTokenIds,
                onClick = { callbacks.onToggleFormat("underline", "<u>", "</u>") },
            ),
        )
        add(
            EditorToolbarAction(
                id = "strike",
                title = strings.strike,
                icon = Icons.Filled.FormatStrikethrough,
                section = EditorToolbarSection.STYLE,
                primary = false,
                isActive = "strike" in activeTokenIds,
                onClick = { callbacks.onToggleFormat("strike", "~~", "~~") },
            ),
        )
        add(
            EditorToolbarAction(
                id = "inline_code",
                title = strings.inlineCode,
                icon = Icons.Filled.Code,
                section = EditorToolbarSection.STYLE,
                primary = false,
                isActive = "inline_code" in activeTokenIds,
                onClick = { callbacks.onToggleFormat("inline_code", "`", "`") },
            ),
        )
        add(
            EditorToolbarAction(
                id = "highlight",
                title = strings.highlight,
                icon = Icons.Filled.FormatColorFill,
                section = EditorToolbarSection.STYLE,
                primary = false,
                isActive = "highlight" in activeTokenIds,
                onClick = { callbacks.onToggleFormat("highlight", "==", "==") },
            ),
        )
        add(
            EditorToolbarAction(
                id = "color",
                title = strings.colorMenu,
                icon = Icons.Filled.Palette,
                section = EditorToolbarSection.STYLE,
                primary = false,
                onClick = callbacks.onOpenColorMode,
            ),
        )
        add(
            EditorToolbarAction(
                id = "link",
                title = strings.link,
                icon = Icons.Filled.Link,
                section = EditorToolbarSection.OBJECTS,
                primary = false,
                onClick = callbacks.onOpenLinkPicker,
            ),
        )
        add(
            EditorToolbarAction(
                id = "quote",
                title = strings.quote,
                icon = Icons.Filled.FormatQuote,
                section = EditorToolbarSection.STYLE,
                primary = false,
                isActive = "quote" in activeTokenIds,
                onClick = callbacks.onToggleQuote,
            ),
        )
        add(
            EditorToolbarAction(
                id = "code_block",
                title = strings.codeBlock,
                glyph = "{ }",
                section = EditorToolbarSection.BLOCKS,
                primary = false,
                isActive = "code_block" in activeTokenIds,
                onClick = callbacks.onToggleCodeBlock,
            ),
        )
    }

    EditorToolbarContext.MATH -> listOf(
        EditorToolbarAction(
            id = "math_exit",
            title = strings.exitBlock,
            glyph = strings.exitBlock,
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = callbacks.onExitSpecialBlock,
        ),
        EditorToolbarAction(
            id = "math_fraction",
            title = strings.mathFraction,
            glyph = "a/b",
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = { callbacks.onInsertMathSnippet("\\frac{a}{b}") },
        ),
        EditorToolbarAction(
            id = "math_exponent",
            title = strings.mathExponent,
            glyph = "x²",
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = { callbacks.onInsertMathSnippet("^{2}") },
        ),
        EditorToolbarAction(
            id = "math_subscript",
            title = strings.mathSubscript,
            glyph = "xᵢ",
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = { callbacks.onInsertMathSnippet("_{i}") },
        ),
        EditorToolbarAction(
            id = "math_sqrt",
            title = strings.mathSqrt,
            glyph = "√x",
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = { callbacks.onInsertMathSnippet("\\sqrt{x}") },
        ),
        EditorToolbarAction(
            id = "math_sum",
            title = strings.mathSum,
            glyph = "∑",
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = { callbacks.onInsertMathSnippet("\\sum_{i=1}^{n}") },
        ),
        EditorToolbarAction(
            id = "math_integral",
            title = strings.mathIntegral,
            glyph = "∫",
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = { callbacks.onInsertMathSnippet("\\int_{a}^{b}") },
        ),
        EditorToolbarAction(
            id = "math_pi",
            title = strings.mathPi,
            glyph = "π",
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = { callbacks.onInsertMathSnippet("\\pi") },
        ),
        EditorToolbarAction(
            id = "math_infinity",
            title = strings.mathInfinity,
            glyph = "∞",
            section = EditorToolbarSection.MATH,
            primary = true,
            tint = AppColors.Accent,
            onClick = { callbacks.onInsertMathSnippet("\\infty") },
        ),
    )

    EditorToolbarContext.CODE -> listOf(
        EditorToolbarAction(
            id = "code_exit",
            title = strings.exitBlock,
            glyph = strings.exitBlock,
            section = EditorToolbarSection.CODE,
            primary = true,
            tint = AppColors.Accent,
            onClick = callbacks.onExitSpecialBlock,
        ),
        EditorToolbarAction(
            id = "code_indent",
            title = strings.codeIndent,
            icon = Icons.AutoMirrored.Filled.FormatIndentIncrease,
            section = EditorToolbarSection.CODE,
            primary = true,
            onClick = { callbacks.onInsertCodeSnippet("  ") },
        ),
        EditorToolbarAction(
            id = "code_braces",
            title = strings.codeBraces,
            glyph = "{ }",
            section = EditorToolbarSection.CODE,
            primary = true,
            onClick = { callbacks.onInsertCodeSnippet("{\n  \n}") },
        ),
        EditorToolbarAction(
            id = "code_parens",
            title = strings.codeParens,
            glyph = "( )",
            section = EditorToolbarSection.CODE,
            primary = true,
            onClick = { callbacks.onInsertCodeSnippet("()") },
        ),
        EditorToolbarAction(
            id = "code_brackets",
            title = strings.codeBrackets,
            glyph = "[ ]",
            section = EditorToolbarSection.CODE,
            primary = true,
            onClick = { callbacks.onInsertCodeSnippet("[]") },
        ),
        EditorToolbarAction(
            id = "code_quotes",
            title = strings.codeQuotes,
            glyph = "\" \"",
            section = EditorToolbarSection.CODE,
            primary = true,
            onClick = { callbacks.onInsertCodeSnippet("\"\"") },
        ),
        EditorToolbarAction(
            id = "code_arrow",
            title = strings.codeArrow,
            glyph = "=>",
            section = EditorToolbarSection.CODE,
            primary = true,
            onClick = { callbacks.onInsertCodeSnippet(" => ") },
        ),
        EditorToolbarAction(
            id = "code_semicolon",
            title = ";",
            glyph = ";",
            section = EditorToolbarSection.CODE,
            primary = true,
            onClick = { callbacks.onInsertCodeSnippet(";") },
        ),
        EditorToolbarAction(
            id = "code_copy",
            title = strings.copyCode,
            icon = Icons.Filled.ContentCopy,
            section = EditorToolbarSection.CODE,
            primary = true,
            onClick = callbacks.onCopyCode,
        ),
    )

    EditorToolbarContext.TABLE -> listOf(
        EditorToolbarAction(
            id = "table_exit",
            title = strings.exitBlock,
            glyph = strings.exitBlock,
            section = EditorToolbarSection.TABLE,
            primary = true,
            tint = AppColors.Accent,
            onClick = callbacks.onExitSpecialBlock,
        ),
        EditorToolbarAction(
            id = "table_add_row",
            title = strings.tableAddRow,
            glyph = strings.tableAddRow,
            section = EditorToolbarSection.TABLE,
            primary = true,
            onClick = callbacks.onTableAddRow,
        ),
        EditorToolbarAction(
            id = "table_add_col",
            title = strings.tableAddCol,
            glyph = strings.tableAddCol,
            section = EditorToolbarSection.TABLE,
            primary = true,
            onClick = callbacks.onTableAddColumn,
        ),
        EditorToolbarAction(
            id = "table_del_row",
            title = strings.tableDelRow,
            glyph = strings.tableDelRow,
            section = EditorToolbarSection.TABLE,
            primary = true,
            onClick = callbacks.onTableDeleteRow,
        ),
        EditorToolbarAction(
            id = "table_del_col",
            title = strings.tableDelCol,
            glyph = strings.tableDelCol,
            section = EditorToolbarSection.TABLE,
            primary = true,
            onClick = callbacks.onTableDeleteColumn,
        ),
        EditorToolbarAction(
            id = "table_align_left",
            title = strings.tableAlignLeft,
            icon = Icons.AutoMirrored.Filled.FormatAlignLeft,
            section = EditorToolbarSection.TABLE,
            primary = true,
            onClick = { callbacks.onTableAlign("left") },
        ),
        EditorToolbarAction(
            id = "table_align_center",
            title = strings.tableAlignCenter,
            icon = Icons.Filled.FormatAlignCenter,
            section = EditorToolbarSection.TABLE,
            primary = true,
            onClick = { callbacks.onTableAlign("center") },
        ),
        EditorToolbarAction(
            id = "table_align_right",
            title = strings.tableAlignRight,
            icon = Icons.AutoMirrored.Filled.FormatAlignRight,
            section = EditorToolbarSection.TABLE,
            primary = true,
            onClick = { callbacks.onTableAlign("right") },
        ),
        EditorToolbarAction(
            id = "table_clear",
            title = strings.tableClear,
            icon = Icons.Filled.Delete,
            section = EditorToolbarSection.TABLE,
            primary = true,
            tint = AppColors.Danger,
            onClick = callbacks.onTableClear,
        ),
    )
}
