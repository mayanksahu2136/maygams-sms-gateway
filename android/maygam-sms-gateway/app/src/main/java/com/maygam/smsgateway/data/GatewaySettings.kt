package com.maygam.smsgateway.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.maygam.smsgateway.core.AttemptState
import com.maygam.smsgateway.core.AttemptStore
import com.maygam.smsgateway.core.TestSmsDecision
import com.maygam.smsgateway.core.TestSmsPolicy
import com.maygam.smsgateway.core.TestSmsState
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.gatewayDataStore by preferencesDataStore(name = "gateway_settings")

enum class ThemePreference { SYSTEM, LIGHT, DARK }

/** Non-sensitive preferences. The backend URL is fixed in code (BackendPolicy); credentials live in CredentialStore. */
data class GatewaySettings(
    val pollIntervalSec: Int = 20,
    val dailyLimit: Int = 100,
    val selectedSubId: Int? = null,
    val useSystemDefaultSim: Boolean = true,
    val autoConnect: Boolean = true,
    val backgroundProcessing: Boolean = true,
    val notificationsEnabled: Boolean = true,
    val themeMode: ThemePreference = ThemePreference.LIGHT,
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
        val USE_SYSTEM_SIM = booleanPreferencesKey("use_system_default_sim")
        val AUTO_CONNECT = booleanPreferencesKey("auto_connect")
        val BG_WORK = booleanPreferencesKey("background_processing")
        val NOTIF = booleanPreferencesKey("notifications_enabled")
        val THEME = stringPreferencesKey("theme_mode")
        val TEST = stringPreferencesKey("test_number")
        val DAILY = stringPreferencesKey("daily_counter")
        val ATTEMPTED = stringPreferencesKey("attempted_jobs")
        val PENDING = stringPreferencesKey("pending_reports")
        val TEST_SMS = stringPreferencesKey("test_sms_state")
    }

    val flow: Flow<GatewaySettings> = store.data.map { p ->
        val theme = runCatching { ThemePreference.valueOf(p[Keys.THEME] ?: "LIGHT") }
            .getOrDefault(ThemePreference.LIGHT)
        GatewaySettings(
            pollIntervalSec = (p[Keys.POLL] ?: 20).coerceIn(MIN_POLL_SEC, MAX_POLL_SEC),
            dailyLimit = (p[Keys.LIMIT] ?: 100).coerceIn(MIN_DAILY_LIMIT, MAX_DAILY_LIMIT),
            selectedSubId = p[Keys.SUB],
            useSystemDefaultSim = p[Keys.USE_SYSTEM_SIM] ?: (p[Keys.SUB] == null),
            autoConnect = p[Keys.AUTO_CONNECT] ?: true,
            backgroundProcessing = p[Keys.BG_WORK] ?: true,
            notificationsEnabled = p[Keys.NOTIF] ?: true,
            themeMode = theme,
            testNumber = p[Keys.TEST].orEmpty(),
            dailyCounterRaw = p[Keys.DAILY],
            pendingRaw = p[Keys.PENDING],
            attemptedRaw = p[Keys.ATTEMPTED],
        )
    }

    suspend fun snapshot(): GatewaySettings = flow.first()

    /**
     * Atomic store for attempt log and daily counter in ONE DataStore edit transaction.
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

    suspend fun saveSelectedSub(subId: Int?, useSystemDefault: Boolean = subId == null) {
        store.edit {
            it[Keys.USE_SYSTEM_SIM] = useSystemDefault
            if (subId == null) {
                it.remove(Keys.SUB)
            } else {
                it[Keys.SUB] = subId
            }
        }
    }

    suspend fun saveAutoConnect(enabled: Boolean) {
        store.edit { it[Keys.AUTO_CONNECT] = enabled }
    }

    suspend fun saveBackgroundProcessing(enabled: Boolean) {
        store.edit { it[Keys.BG_WORK] = enabled }
    }

    suspend fun saveNotificationsEnabled(enabled: Boolean) {
        store.edit { it[Keys.NOTIF] = enabled }
    }

    suspend fun saveThemeMode(theme: ThemePreference) {
        store.edit { it[Keys.THEME] = theme.name }
    }

    suspend fun saveTestNumber(number: String) {
        store.edit { it[Keys.TEST] = number }
    }

    suspend fun savePending(raw: String) {
        store.edit { it[Keys.PENDING] = raw }
    }

    companion object {
        const val MIN_POLL_SEC = 5
        const val MAX_POLL_SEC = 300
        const val MIN_DAILY_LIMIT = 1
        const val MAX_DAILY_LIMIT = 5000
    }
}
