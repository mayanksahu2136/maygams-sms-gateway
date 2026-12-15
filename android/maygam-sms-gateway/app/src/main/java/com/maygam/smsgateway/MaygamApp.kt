package com.maygam.smsgateway

import android.app.Application
import com.maygam.smsgateway.data.AppContainer
import com.maygam.smsgateway.workers.GatewayHeartbeatWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class MaygamApp : Application() {
    lateinit var container: AppContainer
        private set

    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        appScope.launch {
            val settings = container.settings.snapshot()
            GatewayHeartbeatWorker.schedulePeriodic(this@MaygamApp, settings.backgroundProcessing)
        }
    }
}
