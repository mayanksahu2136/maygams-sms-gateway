package com.maygam.smsgateway.ui

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Menu
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.NavigationDrawerItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.maygam.smsgateway.BuildConfig
import com.maygam.smsgateway.R
import com.maygam.smsgateway.about.AboutMaygamScreen
import com.maygam.smsgateway.activity.SmsActivityScreen
import com.maygam.smsgateway.dashboard.HomeScreen
import com.maygam.smsgateway.device.SimDeviceScreen
import com.maygam.smsgateway.diagnostics.DiagnosticsScreen
import com.maygam.smsgateway.navigation.MaygamDestination
import com.maygam.smsgateway.notifications.NotificationsScreen
import com.maygam.smsgateway.pairing.DirectConnectScreen
import com.maygam.smsgateway.presentation.MainViewModel
import com.maygam.smsgateway.service.GatewayStatus
import com.maygam.smsgateway.settings.SettingsScreen
import com.maygam.smsgateway.ui.theme.MaygamColors
import com.maygam.smsgateway.ui.theme.MaygamTheme
import com.maygam.smsgateway.ui.theme.PillTone
import com.maygam.smsgateway.ui.theme.StatusPill
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private val viewModel: MainViewModel by viewModels()

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            viewModel.refreshEnvironment()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            val settings by viewModel.settings.collectAsStateWithLifecycle()
            val splashDone by viewModel.splashDone.collectAsStateWithLifecycle()

            MaygamTheme(preference = settings.themeMode) {
                if (!splashDone) {
                    SplashScreen()
                } else {
                    MaygamMainShell(
                        viewModel = viewModel,
                        onRequestPermissions = { permissionLauncher.launch(requiredPermissions()) },
                    )
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        viewModel.refreshEnvironment()
    }

    companion object {
        fun requiredPermissions(): Array<String> = buildList {
            add(Manifest.permission.SEND_SMS)
            add(Manifest.permission.READ_PHONE_STATE)
            if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
        }.toTypedArray()
    }
}

@Composable
private fun SplashScreen() {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.White)
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Image(
                painter = painterResource(id = R.drawable.ic_maygam_logo),
                contentDescription = "Maygam SMS Gateway",
                modifier = Modifier.size(72.dp),
            )
            Text(
                text = stringResource(R.string.brand_title),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                color = MaygamColors.Primary,
            )
            Text(
                text = "Initializing device & gateway diagnostics…",
                style = MaterialTheme.typography.bodySmall,
                color = MaygamColors.TextSecondary,
            )
            Spacer(Modifier.height(4.dp))
            CircularProgressIndicator(
                color = MaygamColors.Primary,
                strokeWidth = 3.dp,
                modifier = Modifier.size(28.dp),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MaygamMainShell(
    viewModel: MainViewModel,
    onRequestPermissions: () -> Unit,
) {
    val navController = rememberNavController()
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    val navBackStack by navController.currentBackStackEntryAsState()
    val currentRoute = navBackStack?.destination?.route ?: MaygamDestination.HOME.route
    val currentDest = MaygamDestination.entries.firstOrNull { it.route == currentRoute } ?: MaygamDestination.HOME

    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val gatewayState by viewModel.gatewayState.collectAsStateWithLifecycle()
    val diagnostics by viewModel.diagnostics.collectAsStateWithLifecycle()
    val credentials by viewModel.credentials.collectAsStateWithLifecycle()
    val sims by viewModel.sims.collectAsStateWithLifecycle()
    val activities by viewModel.activities.collectAsStateWithLifecycle()
    val notifications by viewModel.notifications.collectAsStateWithLifecycle()
    val unreadCount by viewModel.unreadNotifications.collectAsStateWithLifecycle()
    val hasSmsPerm by viewModel.hasSmsPerm.collectAsStateWithLifecycle()
    val hasPhonePerm by viewModel.hasPhonePerm.collectAsStateWithLifecycle()
    val hasNotifPerm by viewModel.hasNotifPerm.collectAsStateWithLifecycle()
    val directConnect by viewModel.directConnect.collectAsStateWithLifecycle()
    val actionMessage by viewModel.actionMessage.collectAsStateWithLifecycle()

    LaunchedEffect(actionMessage) {
        val msg = actionMessage ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(msg)
        viewModel.clearActionMessage()
    }

    fun navigateTo(dest: MaygamDestination) {
        scope.launch { drawerState.close() }
        if (currentRoute != dest.route) {
            navController.navigate(dest.route) {
                popUpTo(MaygamDestination.HOME.route) { saveState = true }
                launchSingleTop = true
                restoreState = true
            }
        }
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(
                drawerContainerColor = MaterialTheme.colorScheme.surface,
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .statusBarsPadding()
                        .verticalScroll(rememberScrollState()),
                ) {
                    // Drawer Header
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(MaygamColors.PrimarySoft)
                            .padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Image(
                                painter = painterResource(id = R.drawable.ic_maygam_logo),
                                contentDescription = null,
                                modifier = Modifier.size(36.dp),
                            )
                            Column {
                                Text(
                                    "MAYGAM SMS GATEWAY",
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = MaygamColors.PrimaryDark,
                                )
                                Text(
                                    "${Build.MANUFACTURER} ${Build.MODEL}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaygamColors.TextSecondary,
                                )
                            }
                        }
                        StatusPill(
                            text = when {
                                credentials == null -> "Not Paired"
                                gatewayState.status == GatewayStatus.CONNECTED -> "Connected"
                                gatewayState.backendConnected -> "Backend Online"
                                else -> "Disconnected"
                            },
                            tone = if (gatewayState.status == GatewayStatus.CONNECTED) PillTone.GREEN else PillTone.BLUE,
                        )
                    }

                    Spacer(Modifier.height(8.dp))

                    // 8 Drawer Items
                    MaygamDestination.entries.forEach { dest ->
                        val selected = currentDest == dest
                        NavigationDrawerItem(
                            icon = { Icon(dest.icon, contentDescription = null) },
                            label = { Text(dest.label, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal) },
                            badge = if (dest == MaygamDestination.NOTIFICATIONS && unreadCount > 0) {
                                { Badge { Text(unreadCount.toString()) } }
                            } else null,
                            selected = selected,
                            onClick = { navigateTo(dest) },
                            colors = NavigationDrawerItemDefaults.colors(
                                selectedContainerColor = MaygamColors.PrimarySoft,
                                selectedIconColor = MaygamColors.PrimaryDark,
                                selectedTextColor = MaygamColors.PrimaryDark,
                            ),
                            modifier = Modifier.padding(NavigationDrawerItemDefaults.ItemPadding),
                        )
                    }

                    Spacer(Modifier.weight(1f))
                    HorizontalDivider(color = MaygamColors.Border)

                    // Drawer Footer
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(
                            "Version ${BuildConfig.VERSION_NAME} • ${if (gatewayState.backendConnected) "Backend Online" else "Backend Standby"}",
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            "Independent SIM Gateway • Needs Help? Check About Maygam",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        },
    ) {
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            snackbarHost = { SnackbarHost(snackbarHostState) },
            topBar = {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.surface,
                        titleContentColor = MaterialTheme.colorScheme.onSurface,
                    ),
                    navigationIcon = {
                        IconButton(onClick = { scope.launch { drawerState.open() } }) {
                            Icon(Icons.Rounded.Menu, contentDescription = "Open navigation menu")
                        }
                    },
                    title = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Image(
                                painter = painterResource(id = R.drawable.ic_maygam_logo),
                                contentDescription = null,
                                modifier = Modifier.size(22.dp),
                            )
                            Text(currentDest.label, fontWeight = FontWeight.Bold)
                        }
                    },
                    actions = {
                        IconButton(onClick = { navigateTo(MaygamDestination.NOTIFICATIONS) }) {
                            BadgedBox(
                                badge = {
                                    if (unreadCount > 0) {
                                        Badge { Text(unreadCount.toString()) }
                                    }
                                },
                            ) {
                                Icon(Icons.Rounded.Notifications, contentDescription = "Notifications")
                            }
                        }
                    },
                )
            },
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
            ) {
                NavHost(
                    navController = navController,
                    startDestination = MaygamDestination.HOME.route,
                ) {
                    composable(MaygamDestination.HOME.route) {
                        HomeScreen(
                            state = gatewayState,
                            diagnostics = diagnostics,
                            credentials = credentials,
                            sims = sims,
                            sentToday = viewModel.todaySentCount(settings.dailyCounterRaw),
                            recentActivities = activities,
                            onOpenDirectConnect = { navigateTo(MaygamDestination.DIRECT_CONNECT) },
                            onOpenActivity = { navigateTo(MaygamDestination.SMS_ACTIVITY) },
                            onStartGateway = { viewModel.startGatewayService() },
                            onStopGateway = { viewModel.stopGatewayService() },
                        )
                    }
                    composable(MaygamDestination.DIRECT_CONNECT.route) {
                        DirectConnectScreen(
                            uiState = directConnect,
                            credentials = credentials,
                            hasSmsPermission = hasSmsPerm,
                            onRequestPermissions = onRequestPermissions,
                            onStartDirectConnect = { name -> viewModel.startDirectConnect(name) },
                            onCancelDirectConnect = { viewModel.cancelDirectConnect() },
                            onManualPair = { code, name -> viewModel.pairWithManualCode(code, name) },
                            onDisconnect = { viewModel.disconnectDevice() },
                            onStartGateway = { viewModel.startGatewayService() },
                        )
                    }
                    composable(MaygamDestination.SMS_ACTIVITY.route) {
                        SmsActivityScreen(
                            items = activities,
                            onRefresh = { viewModel.runDiagnostics() },
                        )
                    }
                    composable(MaygamDestination.SIM_DEVICE.route) {
                        SimDeviceScreen(
                            credentials = credentials,
                            sims = sims,
                            settings = settings,
                            hasSmsPerm = hasSmsPerm,
                            hasPhonePerm = hasPhonePerm,
                            hasNotifPerm = hasNotifPerm,
                            onRequestPermissions = onRequestPermissions,
                            onSelectSim = { subId, useDefault -> viewModel.selectSim(subId, useDefault) },
                            onTestNumberChange = { viewModel.saveTestNumber(it) },
                            onSendTestSms = { viewModel.sendAuthorizedTestSms(it) },
                        )
                    }
                    composable(MaygamDestination.DIAGNOSTICS.route) {
                        DiagnosticsScreen(
                            snapshot = diagnostics,
                            gatewayState = gatewayState,
                            onRunProbe = { viewModel.runDiagnostics() },
                            onRetryGateway = { viewModel.startGatewayService() },
                        )
                    }
                    composable(MaygamDestination.NOTIFICATIONS.route) {
                        NotificationsScreen(
                            items = notifications,
                            onMarkAllRead = { viewModel.markNotificationsRead() },
                        )
                    }
                    composable(MaygamDestination.SETTINGS.route) {
                        SettingsScreen(
                            settings = settings,
                            credentials = credentials,
                            sims = sims,
                            onToggleAutoConnect = { viewModel.toggleAutoConnect(it) },
                            onToggleBackgroundWork = { viewModel.toggleBackgroundProcessing(it) },
                            onToggleNotifications = { viewModel.toggleNotifications(it) },
                            onSelectTheme = { viewModel.setThemePreference(it) },
                            onOpenSimSettings = { navigateTo(MaygamDestination.SIM_DEVICE) },
                            onOpenDiagnostics = { navigateTo(MaygamDestination.DIAGNOSTICS) },
                            onClearCache = { viewModel.clearLocalCache() },
                            onDisconnectDevice = { viewModel.disconnectDevice() },
                        )
                    }
                    composable(MaygamDestination.ABOUT.route) {
                        AboutMaygamScreen()
                    }
                }
            }
        }
    }
}
