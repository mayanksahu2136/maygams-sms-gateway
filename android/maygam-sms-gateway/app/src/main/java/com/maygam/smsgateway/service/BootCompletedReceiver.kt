package com.maygam.smsgateway.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.maygam.smsgateway.data.CredentialStore
import com.maygam.smsgateway.data.SettingsRepository
import com.maygam.smsgateway.database.AppNotificationEntity
import com.maygam.smsgateway.database.MaygamDatabase
import com.maygam.smsgateway.workers.GatewayHeartbeatWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Handles BOOT_COMPLETED / MY_PACKAGE_REPLACED safely within Android 12+ foreground-service restrictions.
 * Schedules deferrable WorkManager sync and notifies the user if foreground polling awaits app open.
 */
class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return

        val pendingResult = goAsync()
        val appContext = context.applicationContext
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val creds = CredentialStore(appContext).load() ?: return@launch
                val settings = SettingsRepository(appContext).snapshot()
                if (settings.backgroundProcessing) {
                    GatewayHeartbeatWorker.schedulePeriodic(appContext, true)
                    GatewayHeartbeatWorker.triggerOneTimeSync(appContext)
                }
                if (settings.autoConnect) {
                    // Android 12+/14+ generally forbids background BOOT_COMPLETED FGS dataSync starts;
                    // try gracefully if permitted and record transparent status otherwise.
                    val started = runCatching {
                        appContext.startForegroundService(Intent(appContext, GatewayService::class.java))
                        true
                    }.getOrDefault(false)
                    if (!started) {
                        MaygamDatabase.get(appContext).notificationDao().insert(
                            AppNotificationEntity(
                                title = "Device restarted (${creds.deviceId.take(8)})",
                                message = "Background heartbeat scheduled via WorkManager. Open Maygam to resume real-time SMS polling.",
                                severity = "INFO",
                                category = "SYSTEM",
                                createdAtMs = System.currentTimeMillis(),
                            )
                        )
                    }
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
