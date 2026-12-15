package com.maygam.smsgateway.data

import android.content.Context
import com.maygam.smsgateway.api.GatewayApi
import com.maygam.smsgateway.database.MaygamDatabase
import com.maygam.smsgateway.diagnostics.DiagnosticsRunner
import com.maygam.smsgateway.diagnostics.NetworkMonitor

class AppContainer(context: Context) {
    private val appContext = context.applicationContext

    val database: MaygamDatabase = MaygamDatabase.get(appContext)
    val settings: SettingsRepository = SettingsRepository(appContext)
    val credentials: CredentialStore = CredentialStore(appContext)
    val api: GatewayApi = GatewayApi()
    val networkMonitor: NetworkMonitor = NetworkMonitor(appContext)
    val diagnosticsRunner: DiagnosticsRunner = DiagnosticsRunner(networkMonitor, credentials, api)
}
