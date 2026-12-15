package com.maygam.smsgateway.workers

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.maygam.smsgateway.api.GatewayApi
import com.maygam.smsgateway.core.ConflictException
import com.maygam.smsgateway.core.PendingQueue
import com.maygam.smsgateway.core.PendingReport
import com.maygam.smsgateway.core.UnauthorizedException
import com.maygam.smsgateway.data.CredentialStore
import com.maygam.smsgateway.data.SettingsRepository
import com.maygam.smsgateway.database.AppNotificationEntity
import com.maygam.smsgateway.database.MaygamDatabase
import com.maygam.smsgateway.service.GatewayState
import com.maygam.smsgateway.sms.SimInfo
import java.util.concurrent.TimeUnit

/**
 * WorkManager periodic background heartbeat & pending result reporter.
 * Complies with Android Doze/App Standby by performing deferrable sync within WorkManager constraints.
 */
class GatewayHeartbeatWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val creds = CredentialStore(applicationContext).load() ?: return Result.success()
        val settings = SettingsRepository(applicationContext)
        val snap = settings.snapshot()
        if (!snap.backgroundProcessing) return Result.success()

        val sims = SimInfo.list(applicationContext)
        val selectedSlot = sims.firstOrNull { it.subId == snap.selectedSubId }?.slotIndex
        val api = GatewayApi()
        if (!api.isConfigured()) return Result.success()

        return try {
            val hb = api.heartbeat(
                token = creds.token,
                simAvailable = sims.isNotEmpty(),
                selectedSimSlot = selectedSlot,
                sims = sims,
            )
            // Flush any offline pending reports safely
            val decoded = PendingQueue.decode(snap.pendingRaw)
            if (decoded.items.isNotEmpty()) {
                val remaining = mutableListOf<PendingReport>()
                var idx = 0
                while (idx < decoded.items.size) {
                    val rep = decoded.items[idx]
                    try {
                        api.reportResult(creds.token, rep.jobId, rep.status, rep.reason, rep.simSlotUsed)
                    } catch (_: ConflictException) {
                        // Already terminal on backend
                    } catch (u: UnauthorizedException) {
                        throw u
                    } catch (_: Exception) {
                        remaining += decoded.items.subList(idx, decoded.items.size)
                        break
                    }
                    idx++
                }
                settings.savePending(PendingQueue.encode(remaining))
            }

            val now = System.currentTimeMillis()
            GatewayState.edit {
                it.copy(
                    backendConnected = true,
                    pendingCount = hb.pendingCount,
                    lastHeartbeatAtMs = now,
                    lastSyncAtMs = now,
                )
            }
            Result.success()
        } catch (_: UnauthorizedException) {
            CredentialStore(applicationContext).clear()
            MaygamDatabase.get(applicationContext).notificationDao().insert(
                AppNotificationEntity(
                    title = "Device credential revoked",
                    message = "Maygam backend rejected this phone token. Re-pair via Direct Connect.",
                    severity = "ERROR",
                    category = "PAIRING",
                    createdAtMs = System.currentTimeMillis(),
                )
            )
            Result.failure()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "maygam_periodic_heartbeat"
        private const val IMMEDIATE_WORK_NAME = "maygam_immediate_sync"

        fun schedulePeriodic(context: Context, enabled: Boolean) {
            val wm = WorkManager.getInstance(context.applicationContext)
            if (!enabled) {
                wm.cancelUniqueWork(PERIODIC_WORK_NAME)
                return
            }
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<GatewayHeartbeatWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            wm.enqueueUniquePeriodicWork(PERIODIC_WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, req)
        }

        fun triggerOneTimeSync(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<GatewayHeartbeatWorker>()
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(IMMEDIATE_WORK_NAME, ExistingWorkPolicy.KEEP, req)
        }
    }
}
