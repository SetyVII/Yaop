package org.yaop.ui.editor

// Code block: monospaced editor with a language picker.

import android.content.ClipData
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.ui.theme.AppColors
import kotlinx.coroutines.launch

private val CODE_LANGUAGES = listOf(
    "javascript" to R.string.language_javascript,
    "typescript" to R.string.language_typescript,
    "kotlin" to R.string.language_kotlin,
    "python" to R.string.language_python,
    "java" to R.string.language_java,
    "cpp" to R.string.language_cpp,
    "html" to R.string.language_html,
    "css" to R.string.language_css,
    "json" to R.string.language_json,
    "sql" to R.string.language_sql,
    "markdown" to R.string.language_markdown,
    "shell" to R.string.language_shell,
)

@Composable
fun CodeBlockView(
    block: Block.Code,
    focusRequester: FocusRequester,
    onFocusGained: () -> Unit,
    onUpdate: (Block) -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier,
    onExitBlock: (() -> Unit)? = null,
) {
    val clipboard = LocalClipboard.current
    val coroutineScope = rememberCoroutineScope()
    var showLangMenu by remember { mutableStateOf(value = false) }
    var showOptionsMenu by remember { mutableStateOf(value = false) }

    val currentLangLabel = CODE_LANGUAGES.find { it.first.equals(block.language, ignoreCase = true) }?.let {
        stringResource(it.second)
    } ?: block.language.replaceFirstChar { it.uppercase() }

    val (badgeText, badgeColor, badgeTextColor) = when (block.language.lowercase()) {
        "javascript", "js" -> Triple("JS", Color(0xFFF7DF1E), Color.Black)
        "typescript", "ts" -> Triple("TS", Color(0xFF3178C6), Color.White)
        "kotlin", "kt" -> Triple("KT", Color(0xFF7F52FF), Color.White)
        "python", "py" -> Triple("PY", Color(0xFF3776AB), Color.White)
        "html" -> Triple("HTML", Color(0xFFE34F26), Color.White)
        "css" -> Triple("CSS", Color(0xFF1572B6), Color.White)
        "json" -> Triple("JSON", Color(0xFF5A5A5A), Color.White)
        "sql" -> Triple("SQL", Color(0xFFCC292B), Color.White)
        else -> Triple(block.language.take(3).uppercase(), AppColors.BorderHover, Color.White)
    }

    var textFieldValue by remember {
        mutableStateOf(TextFieldValue(block.code, TextRange(block.code.length)))
    }
    var lastEmittedCode by remember { mutableStateOf(block.code) }

    LaunchedEffect(block.code) {
        if (block.code != lastEmittedCode && block.code != textFieldValue.text) {
            lastEmittedCode = block.code
            textFieldValue = TextFieldValue(
                text = block.code,
                selection = TextRange(
                    textFieldValue.selection.start.coerceIn(0, block.code.length),
                    textFieldValue.selection.end.coerceIn(0, block.code.length),
                ),
            )
        }
    }

    val lineCount = remember(textFieldValue.text) {
        val lines = textFieldValue.text.lines()
        if (lines.isEmpty()) 1 else lines.size
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(AppColors.CodeBackground, RoundedCornerShape(10.dp))
            .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .clickable { showLangMenu = true }
                        .padding(horizontal = 4.dp, vertical = 2.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(4.dp))
                            .background(badgeColor, RoundedCornerShape(4.dp))
                            .padding(horizontal = 4.dp, vertical = 2.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = badgeText,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = badgeTextColor,
                        )
                    }
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = currentLangLabel,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = AppColors.TextPrimary,
                    )
                    Spacer(modifier = Modifier.width(2.dp))
                    Icon(
                        Icons.Default.KeyboardArrowDown,
                        contentDescription = null,
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(16.dp),
                    )
                }

                DropdownMenu(
                    expanded = showLangMenu,
                    onDismissRequest = { showLangMenu = false },
                    modifier = Modifier.background(AppColors.SurfaceElevated),
                ) {
                    CODE_LANGUAGES.forEach { (langKey, strRes) ->
                        DropdownMenuItem(
                            text = { Text(stringResource(strRes), color = AppColors.TextPrimary) },
                            onClick = {
                                onUpdate(block.copy(language = langKey))
                                showLangMenu = false
                            },
                        )
                    }
                }
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(
                    onClick = {
                        coroutineScope.launch {
                            clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("code", block.code)))
                        }
                    },
                    modifier = Modifier.size(28.dp),
                ) {
                    Icon(
                        Icons.Default.ContentCopy,
                        contentDescription = stringResource(R.string.copy_code),
                        tint = AppColors.TextSecondary,
                        modifier = Modifier.size(16.dp),
                    )
                }
                Spacer(modifier = Modifier.width(4.dp))
                Box {
                    IconButton(
                        onClick = { showOptionsMenu = true },
                        modifier = Modifier.size(28.dp),
                    ) {
                        Icon(
                            Icons.Default.MoreHoriz,
                            contentDescription = stringResource(R.string.code_options),
                            tint = AppColors.TextSecondary,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                    DropdownMenu(
                        expanded = showOptionsMenu,
                        onDismissRequest = { showOptionsMenu = false },
                        modifier = Modifier.background(AppColors.SurfaceElevated),
                    ) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.action_clear_code), color = AppColors.TextPrimary) },
                            onClick = {
                                textFieldValue = TextFieldValue("")
                                onUpdate(block.copy(code = ""))
                                showOptionsMenu = false
                            },
                        )
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.action_delete_block), color = AppColors.Danger) },
                            onClick = {
                                onDelete()
                                showOptionsMenu = false
                            },
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        Row(modifier = Modifier.fillMaxWidth()) {
            val gutterText = remember(lineCount) {
                (1..lineCount).joinToString("\n")
            }
            Text(
                text = gutterText,
                fontFamily = FontFamily.Monospace,
                fontSize = 13.sp,
                lineHeight = 20.sp,
                color = AppColors.TextTertiary,
                modifier = Modifier.padding(end = 12.dp),
            )

            BasicTextField(
                value = textFieldValue,
                onValueChange = { newValue ->
                    // Exit code block when pressing Enter on an empty trailing line
                    if (onExitBlock != null &&
                        newValue.text.length > textFieldValue.text.length &&
                        newValue.text.endsWith("\n\n")
                    ) {
                        val trimmedCode = newValue.text.trimEnd('\n')
                        lastEmittedCode = trimmedCode
                        textFieldValue = TextFieldValue(trimmedCode, TextRange(trimmedCode.length))
                        onUpdate(block.copy(code = trimmedCode))
                        onExitBlock()
                        return@BasicTextField
                    }
                    textFieldValue = newValue
                    if (newValue.text != lastEmittedCode) {
                        lastEmittedCode = newValue.text
                        onUpdate(block.copy(code = newValue.text))
                    }
                },
                textStyle = TextStyle(
                    fontFamily = FontFamily.Monospace,
                    fontSize = 13.sp,
                    lineHeight = 20.sp,
                    color = AppColors.TextPrimary,
                ),
                cursorBrush = SolidColor(AppColors.Accent),
                modifier = Modifier
                    .weight(1f)
                    .focusRequester(focusRequester)
                    .onFocusChanged { if (it.isFocused) onFocusGained() },
                keyboardOptions = KeyboardOptions(
                    capitalization = KeyboardCapitalization.None,
                    autoCorrectEnabled = false,
                    imeAction = ImeAction.Default,
                ),
                decorationBox = { innerTextField ->
                    if (textFieldValue.text.isEmpty()) {
                        Text(
                            text = stringResource(R.string.placeholder_code),
                            fontFamily = FontFamily.Monospace,
                            fontSize = 13.sp,
                            lineHeight = 20.sp,
                            color = AppColors.TextTertiary,
                        )
                    }
                    innerTextField()
                },
            )
        }
    }
}
