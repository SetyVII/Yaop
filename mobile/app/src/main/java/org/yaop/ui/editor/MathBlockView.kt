package org.yaop.ui.editor

// Display-math block: LaTeX source and its rendered preview.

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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yaop.R
import org.yaop.core.model.Block
import org.yaop.ui.theme.AppColors

@Composable
fun MathBlockView(
    block: Block.Math,
    focusRequester: FocusRequester,
    isFocused: Boolean,
    onFocusGained: () -> Unit,
    onUpdate: (Block) -> Unit,
    modifier: Modifier = Modifier,
    onFocusCleared: () -> Unit = {},
    onExitBlock: (() -> Unit)? = null,
) {
    val focusManager = LocalFocusManager.current

    var isTextFieldFocused by remember { mutableStateOf(value = false) }
    var forceCollapsed by remember { mutableStateOf(value = false) }

    LaunchedEffect(isFocused) {
        if (!isFocused) {
            forceCollapsed = false
            isTextFieldFocused = false
        }
    }

    val isEditing = (isFocused || isTextFieldFocused) && !forceCollapsed

    val presentableMath = remember(block.latex) {
        LatexFormatter.formatToPresentable(block.latex)
    }

    var textFieldValue by remember {
        mutableStateOf(TextFieldValue(block.latex, TextRange(block.latex.length)))
    }
    var lastEmittedLatex by remember { mutableStateOf(block.latex) }

    LaunchedEffect(block.latex) {
        if (block.latex != lastEmittedLatex && block.latex != textFieldValue.text) {
            lastEmittedLatex = block.latex
            textFieldValue = TextFieldValue(
                text = block.latex,
                selection = TextRange(
                    textFieldValue.selection.start.coerceIn(0, block.latex.length),
                    textFieldValue.selection.end.coerceIn(0, block.latex.length),
                ),
            )
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
    ) {
        // 1. Presentable / Final LaTeX Card
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(AppColors.Surface, RoundedCornerShape(14.dp))
                .border(
                    width = 1.dp,
                    color = if (isEditing) AppColors.Accent.copy(alpha = 0.5f) else AppColors.BorderSubtle,
                    shape = RoundedCornerShape(10.dp),
                )
                .clickable {
                    forceCollapsed = false
                    onFocusGained()
                    focusRequester.requestFocus()
                }
                .padding(horizontal = 14.dp, vertical = 12.dp),
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (isEditing) {
                        Text(
                            text = stringResource(R.string.tex_preview_title),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AppColors.TextSecondary,
                        )
                    } else {
                        Spacer(modifier = Modifier.weight(1f))
                    }

                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(4.dp))
                            .background(AppColors.Ice.copy(alpha = 0.25f), RoundedCornerShape(4.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = stringResource(R.string.tex_badge),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color.White,
                        )
                    }
                }

                Spacer(modifier = Modifier.height(6.dp))

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    if (presentableMath.isNotBlank()) {
                        Text(
                            text = presentableMath,
                            style = TextStyle(
                                fontFamily = FontFamily.Serif,
                                fontSize = 18.sp,
                                fontStyle = FontStyle.Italic,
                                fontWeight = FontWeight.Normal,
                                color = AppColors.TextPrimary,
                                textAlign = TextAlign.Center,
                                lineHeight = 26.sp,
                                letterSpacing = 0.5.sp,
                            ),
                            textAlign = TextAlign.Center,
                        )
                    } else {
                        Text(
                            text = stringResource(R.string.empty_math_formula),
                            style = TextStyle(
                                fontFamily = FontFamily.Serif,
                                fontSize = 14.sp,
                                fontStyle = FontStyle.Italic,
                                color = AppColors.TextTertiary,
                                textAlign = TextAlign.Center,
                            ),
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }

        // 2. TeX-Code card - ONLY VISIBLE WHEN EDITING
        if (isEditing) {
            Spacer(modifier = Modifier.height(10.dp))

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(AppColors.CodeBackground, RoundedCornerShape(10.dp))
                    .border(1.dp, AppColors.BorderSubtle, RoundedCornerShape(10.dp))
                    .padding(horizontal = 14.dp, vertical = 12.dp),
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = stringResource(R.string.tex_code_title),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            color = AppColors.TextSecondary,
                        )

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .clickable {
                                    forceCollapsed = true
                                    isTextFieldFocused = false
                                    focusManager.clearFocus()
                                    onFocusCleared()
                                    onExitBlock?.invoke()
                                }
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                        ) {
                            Icon(
                                Icons.Default.Check,
                                contentDescription = stringResource(R.string.action_done),
                                tint = AppColors.Accent,
                                modifier = Modifier.size(14.dp),
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = stringResource(R.string.action_done),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = AppColors.Accent,
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))

                    BasicTextField(
                        value = textFieldValue,
                        onValueChange = { newValue ->
                            // Exit math block when pressing Enter on an empty trailing line
                            if (onExitBlock != null &&
                                newValue.text.length > textFieldValue.text.length &&
                                newValue.text.endsWith("\n\n")
                            ) {
                                val trimmedLatex = newValue.text.trimEnd('\n')
                                lastEmittedLatex = trimmedLatex
                                textFieldValue = TextFieldValue(trimmedLatex, TextRange(trimmedLatex.length))
                                onUpdate(block.copy(latex = trimmedLatex))
                                onExitBlock()
                                return@BasicTextField
                            }
                            textFieldValue = newValue
                            if (newValue.text != lastEmittedLatex) {
                                lastEmittedLatex = newValue.text
                                onUpdate(block.copy(latex = newValue.text))
                            }
                        },
                        textStyle = TextStyle(
                            fontFamily = FontFamily.Monospace,
                            fontSize = 14.sp,
                            color = AppColors.TextPrimary,
                        ),
                        cursorBrush = SolidColor(AppColors.Accent),
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 36.dp)
                            .focusRequester(focusRequester)
                            .onFocusChanged { state ->
                                isTextFieldFocused = state.isFocused
                                if (state.isFocused) onFocusGained()
                            },
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.None,
                            autoCorrectEnabled = false,
                            imeAction = ImeAction.Default,
                        ),
                        decorationBox = { innerTextField ->
                            if (textFieldValue.text.isEmpty()) {
                                Text(
                                    text = stringResource(R.string.placeholder_math),
                                    style = TextStyle(
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 14.sp,
                                        color = AppColors.TextTertiary,
                                    ),
                                )
                            }
                            innerTextField()
                        },
                    )

                    Spacer(modifier = Modifier.height(8.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.clickable { /* Learn more action */ },
                        ) {
                            Icon(
                                Icons.AutoMirrored.Filled.OpenInNew,
                                contentDescription = null,
                                tint = AppColors.TextSecondary,
                                modifier = Modifier.size(14.dp),
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = stringResource(R.string.learn_more),
                                fontSize = 12.sp,
                                color = AppColors.TextSecondary,
                            )
                        }
                    }
                }
            }
        }
    }
}
