package com.pdtechno.smsgateway.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.pdtechno.smsgateway.core.AttemptState
import com.pdtechno.smsgateway.core.AttemptStore
import com.pdtechno.smsgateway.core.TestSmsDecision
import com.pdtechno.smsgateway.core.TestSmsPolicy
import com.pdtechno.smsgateway.core.TestSmsState
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.gatewayDataStore by preferencesDataStore(name = "gateway_settings")

/** Non-sensitive settings. The backend URL is fixed in code (see BackendPolicy); credentials live in CredentialStore. */
data class GatewaySettings(
    val pollIntervalSec: Int = 20,
    val dailyLimit: Int = 50,
    val selectedSubId: Int? = null,
    val testNumber: String = "",
    val dailyCounterRaw: String? = null,
    val pendingRaw: String? = null,
    val attemptedRaw: String? = null,
)

class SettingsRepository(context: Context) {

    private val store = context.applicationContext.gatewayDataStore

    private object Keys {
        val POLL = intPreferencesKey("poll_interval_sec")
        val LIMIT = intPreferencesKey("daily_limit")
        val SUB = intPreferencesKey("selected_sub_id")
        val TEST = stringPreferencesKey("test_number")
        /** Customer OTP daily counter and attempt log. Only ever written together, inside one transaction. */
        val DAILY = stringPreferencesKey("daily_counter")
        val ATTEMPTED = stringPreferencesKey("attempted_jobs")
        val PENDING = stringPreferencesKey("pending_reports")
        /** Separate state for the manual TEST SMS button. Never shares limits with customer jobs. */
        val TEST_SMS = stringPreferencesKey("test_sms_state")
        /** Stage 0 let users type a backend URL. It is ignored now; this key is only removed. */
        val LEGACY_API_URL = stringPreferencesKey("api_base_url")
    }

    val flow: Flow<GatewaySettings> = store.data.map { p ->
        GatewaySettings(
            pollIntervalSec = (p[Keys.POLL] ?: 20).coerceIn(MIN_POLL_SEC, MAX_POLL_SEC),
            dailyLimit = (p[Keys.LIMIT] ?: 50).coerceIn(MIN_DAILY_LIMIT, MAX_DAILY_LIMIT),
            selectedSubId = p[Keys.SUB],
            testNumber = p[Keys.TEST].orEmpty(),
            dailyCounterRaw = p[Keys.DAILY],
            pendingRaw = p[Keys.PENDING],
            attemptedRaw = p[Keys.ATTEMPTED],
        )
    }

    suspend fun snapshot(): GatewaySettings = flow.first()

    /**
     * Atomic store for the attempt log and the daily counter. [AttemptRecorder] applies its transform through this.
     * Both keys are read and written in ONE DataStore edit transaction: a crash cannot leave an attempt recorded
     * without its counter increment. If the edit throws, nothing was committed and the caller must not send.
     */
    val attemptStore: AttemptStore = object : AttemptStore {
        override suspend fun transact(transform: (AttemptState) -> AttemptState): AttemptState {
            var committed: AttemptState? = null
            store.edit { prefs ->
                val current = AttemptState(prefs[Keys.ATTEMPTED], prefs[Keys.DAILY])
                val next = transform(current)
                val attempted = next.attemptedRaw
                val daily = next.dailyRaw
                if (attempted == null) prefs.remove(Keys.ATTEMPTED) else prefs[Keys.ATTEMPTED] = attempted
                if (daily == null) prefs.remove(Keys.DAILY) else prefs[Keys.DAILY] = daily
                committed = next
            }
            return committed ?: error("attempt transaction did not run")
        }
    }

    /**
     * Reserves one TEST SMS (cooldown and daily limit) and persists the reservation before the caller sends.
     * Throws if the reservation cannot be saved; the caller must then not send.
     */
    suspend fun tryReserveTestSms(nowMs: Long, today: String): TestSmsDecision {
        var decision: TestSmsDecision? = null
        store.edit { prefs ->
            val d = TestSmsPolicy.reserve(nowMs, today, TestSmsState.parse(prefs[Keys.TEST_SMS]))
            decision = d
            if (d is TestSmsDecision.Allowed) prefs[Keys.TEST_SMS] = d.next.serialize()
        }
        return decision ?: error("test SMS reservation did not run")
    }

    suspend fun savePollInterval(seconds: Int) {
        store.edit { it[Keys.POLL] = seconds.coerceIn(MIN_POLL_SEC, MAX_POLL_SEC) }
    }

    suspend fun saveDailyLimit(limit: Int) {
        store.edit { it[Keys.LIMIT] = limit.coerceIn(MIN_DAILY_LIMIT, MAX_DAILY_LIMIT) }
    }

    suspend fun saveSelectedSub(subId: Int?) {
        store.edit {
            if (subId == null) {
                it.remove(Keys.SUB)
            } else {
                it[Keys.SUB] = subId
            }
        }
    }

    suspend fun saveTestNumber(number: String) {
        store.edit { it[Keys.TEST] = number }
    }

    suspend fun savePending(raw: String) {
        store.edit { it[Keys.PENDING] = raw }
    }

    suspend fun removeLegacyBackendUrl() {
        store.edit { it.remove(Keys.LEGACY_API_URL) }
    }

    companion object {
        const val MIN_POLL_SEC = 15
        const val MAX_POLL_SEC = 30
        const val MIN_DAILY_LIMIT = 1
        const val MAX_DAILY_LIMIT = 500
    }
}
