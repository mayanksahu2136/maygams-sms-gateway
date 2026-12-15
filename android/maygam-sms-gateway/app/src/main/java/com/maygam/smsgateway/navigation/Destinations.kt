package com.maygam.smsgateway.navigation

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SimCard
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material.icons.rounded.WifiFind
import androidx.compose.ui.graphics.vector.ImageVector

enum class MaygamDestination(
    val route: String,
    val label: String,
    val icon: ImageVector,
) {
    HOME("home", "Home", Icons.Rounded.Home),
    DIRECT_CONNECT("direct_connect", "Direct Connect", Icons.Rounded.Link),
    SMS_ACTIVITY("sms_activity", "SMS Activity", Icons.Rounded.Sms),
    SIM_DEVICE("sim_device", "SIM & Device", Icons.Rounded.SimCard),
    DIAGNOSTICS("diagnostics", "Connection Diagnostics", Icons.Rounded.WifiFind),
    NOTIFICATIONS("notifications", "Notifications", Icons.Rounded.Notifications),
    SETTINGS("settings", "Settings", Icons.Rounded.Settings),
    ABOUT("about", "About Maygam", Icons.Rounded.Info),
}
