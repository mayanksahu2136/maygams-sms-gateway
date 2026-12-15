package com.maygam.smsgateway.ui.theme

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.maygam.smsgateway.data.ThemePreference

object MaygamColors {
    val Primary = Color(0xFF2563EB)
    val PrimaryDark = Color(0xFF1D4ED8)
    val PrimarySoft = Color(0xFFEFF6FF)
    val Background = Color(0xFFF8FAFC)
    val Surface = Color(0xFFFFFFFF)
    val TextPrimary = Color(0xFF0F172A)
    val TextSecondary = Color(0xFF64748B)
    val Success = Color(0xFF16A34A)
    val SuccessBg = Color(0xFFDCFCE7)
    val Warning = Color(0xFFF59E0B)
    val WarningBg = Color(0xFFFEF3C7)
    val Error = Color(0xFFDC2626)
    val ErrorBg = Color(0xFFFEE2E2)
    val Border = Color(0xFFE2E8F0)
}

private val LightColors = lightColorScheme(
    primary = MaygamColors.Primary,
    onPrimary = Color.White,
    primaryContainer = MaygamColors.PrimarySoft,
    onPrimaryContainer = MaygamColors.PrimaryDark,
    secondary = MaygamColors.PrimaryDark,
    onSecondary = Color.White,
    background = MaygamColors.Background,
    onBackground = MaygamColors.TextPrimary,
    surface = MaygamColors.Surface,
    onSurface = MaygamColors.TextPrimary,
    surfaceVariant = MaygamColors.PrimarySoft,
    onSurfaceVariant = MaygamColors.TextSecondary,
    outline = MaygamColors.Border,
    error = MaygamColors.Error,
    onError = Color.White,
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF3B82F6),
    onPrimary = Color.White,
    primaryContainer = Color(0xFF1E3A8A),
    onPrimaryContainer = Color(0xFFDBEAFE),
    background = Color(0xFF0F172A),
    onBackground = Color(0xFFF8FAFC),
    surface = Color(0xFF1E293B),
    onSurface = Color(0xFFF8FAFC),
    surfaceVariant = Color(0xFF334155),
    onSurfaceVariant = Color(0xFFCBD5E1),
    outline = Color(0xFF334155),
    error = Color(0xFFF87171),
    onError = Color(0xFF450A0A),
)

private val MaygamTypography = Typography(
    headlineSmall = TextStyle(fontSize = 22.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.3).sp),
    titleLarge = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.Bold),
    titleMedium = TextStyle(fontSize = 15.sp, fontWeight = FontWeight.SemiBold),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
    bodySmall = TextStyle(fontSize = 12.sp, lineHeight = 16.sp),
    labelMedium = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.SemiBold),
)

@Composable
fun MaygamTheme(
    preference: ThemePreference = ThemePreference.LIGHT,
    content: @Composable () -> Unit,
) {
    val useDark = when (preference) {
        ThemePreference.DARK -> true
        ThemePreference.LIGHT -> false
        ThemePreference.SYSTEM -> isSystemInDarkTheme()
    }
    MaterialTheme(
        colorScheme = if (useDark) DarkColors else LightColors,
        typography = MaygamTypography,
        shapes = Shapes(
            extraSmall = RoundedCornerShape(8.dp),
            small = RoundedCornerShape(10.dp),
            medium = RoundedCornerShape(14.dp),
            large = RoundedCornerShape(18.dp),
            extraLarge = RoundedCornerShape(24.dp),
        ),
        content = content,
    )
}

enum class PillTone { BLUE, GREEN, AMBER, RED, NEUTRAL }

@Composable
fun StatusPill(
    text: String,
    tone: PillTone,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
) {
    val (bg, fg) = when (tone) {
        PillTone.BLUE -> MaygamColors.PrimarySoft to MaygamColors.PrimaryDark
        PillTone.GREEN -> MaygamColors.SuccessBg to Color(0xFF15803D)
        PillTone.AMBER -> MaygamColors.WarningBg to Color(0xFFB45309)
        PillTone.RED -> MaygamColors.ErrorBg to MaygamColors.Error
        PillTone.NEUTRAL -> Color(0xFFF1F5F9) to MaygamColors.TextSecondary
    }
    Surface(
        modifier = modifier,
        color = bg,
        shape = RoundedCornerShape(999.dp),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            if (icon != null) {
                Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(13.dp))
            }
            Text(text = text, color = fg, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
fun MaygamCard(
    modifier: Modifier = Modifier,
    highlighted: Boolean = false,
    content: @Composable () -> Unit,
) {
    Surface(
        modifier = modifier,
        color = if (highlighted) MaygamColors.PrimarySoft else MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(
            width = 1.dp,
            color = if (highlighted) Color(0xFFBFDBFE) else MaterialTheme.colorScheme.outline,
        ),
        shadowElevation = if (highlighted) 0.dp else 1.dp,
    ) {
        content()
    }
}

object QrBitmapGenerator {
    fun generate(content: String, sizePx: Int = 512): Bitmap? = runCatching {
        val hints = mapOf(EncodeHintType.MARGIN to 1)
        val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx, hints)
        val pixels = IntArray(sizePx * sizePx)
        for (y in 0 until sizePx) {
            val offset = y * sizePx
            for (x in 0 until sizePx) {
                pixels[offset + x] = if (matrix.get(x, y)) AndroidColor.parseColor("#0F172A") else AndroidColor.WHITE
            }
        }
        Bitmap.createBitmap(pixels, sizePx, sizePx, Bitmap.Config.ARGB_8888)
    }.getOrNull()
}
