package com.pdtechno.smsgateway.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val PdtNavy = Color(0xFF0B1F3A)
val PdtBlue = Color(0xFF2563EB)
val PdtRed = Color(0xFFB91C1C)
val PdtGreen = Color(0xFF15803D)
val PdtAmber = Color(0xFFB45309)
val PdtGrey = Color(0xFF475569)

private val PdtScheme = lightColorScheme(
    primary = PdtBlue,
    onPrimary = Color.White,
    secondary = PdtNavy,
    background = Color.White,
    onBackground = PdtNavy,
    surface = Color.White,
    onSurface = PdtNavy,
    error = PdtRed,
)

@Composable
fun PdtTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = PdtScheme, content = content)
}
