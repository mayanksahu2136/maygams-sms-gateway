package com.maygam.smsgateway.api

import android.os.Build
import com.maygam.smsgateway.BuildConfig
import com.maygam.smsgateway.core.ApiException
import com.maygam.smsgateway.core.ApiPaths
import com.maygam.smsgateway.core.Backoff
import com.maygam.smsgateway.core.BackendNotConfiguredException
import com.maygam.smsgateway.core.ClaimedJob
import com.maygam.smsgateway.core.ConflictException
import com.maygam.smsgateway.core.DeviceCredentials
import com.maygam.smsgateway.core.HttpRetryPolicy
import com.maygam.smsgateway.core.Ids
import com.maygam.smsgateway.core.MalformedResponseException
import com.maygam.smsgateway.core.PairingCompleteResult
import com.maygam.smsgateway.core.PairingSessionInfo
import com.maygam.smsgateway.core.ReportStatus
import com.maygam.smsgateway.core.UnauthorizedException
import com.maygam.smsgateway.sms.SimOption
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import java.time.format.DateTimeParseException
import java.util.UUID
import java.util.concurrent.TimeUnit

data class HeartbeatResult(val pendingCount: Int)

/**
 * HTTPS client for Maygam SMS Gateway routes.
 *  - Base URL fixed from build-time BackendConfig (empty means explicit "Backend not configured" state).
 *  - Redirects disabled so bearer credentials can never leave the approved host.
 *  - Response bodies are never logged because jobs/next carries message text.
 */
class GatewayApi {

    private val configuredBase: String? = BackendConfig.baseUrlOrNull

    fun isConfigured(): Boolean = configuredBase != null

    private fun requireBaseUrl(): String = configuredBase ?: throw BackendNotConfiguredException()

    /** Public backend health check (GET /api/v1/health). Throws IOException / ApiException on error. */
    suspend fun healthCheck(): Boolean {
        val text = call(getPublic("/health"))
        val json = parseObject(text)
        val data = json.optJSONObject("data")
        return json.optBoolean("success", false) && data?.optString("status") == "healthy"
    }

    /** Starts an App-initiated Direct Connect pairing session. */
    suspend fun startPairingSession(deviceName: String): PairingSessionInfo {
        val body = JSONObject()
            .put("deviceName", deviceName)
            .put("manufacturer", Build.MANUFACTURER)
            .put("model", Build.MODEL)
            .put("androidVersion", Build.VERSION.RELEASE)
            .put("appVersion", BuildConfig.VERSION_NAME)
        val json = parseObject(call(post("/sms-gateway/pairing-sessions", body, token = null)))
        return try {
            val sessionId = json.getString("sessionId")
            if (!Ids.isValidJobId(sessionId)) throw MalformedResponseException()
            val pairingCode = json.getString("pairingCode")
            val secret = json.getString("sessionSecret")
            val expiresAt = Instant.parse(json.getString("expiresAt")).toEpochMilli()
            val pollSec = json.optInt("pollIntervalSeconds", 3).coerceIn(2, 15)
            val qrPayload = "maygam://pair?code=$pairingCode&session=$sessionId"
            PairingSessionInfo(
                sessionId = sessionId,
                pairingCode = pairingCode,
                sessionSecret = secret,
                expiresAtMs = expiresAt,
                pollIntervalSeconds = pollSec,
                qrPayload = qrPayload,
            )
        } catch (e: JSONException) {
            throw MalformedResponseException()
        } catch (e: DateTimeParseException) {
            throw MalformedResponseException()
        }
    }

    suspend fun completePairingSession(sessionId: String, sessionSecret: String): PairingCompleteResult {
        val path = try {
            ApiPaths.pairingCompletePath(sessionId)
        } catch (e: IllegalArgumentException) {
            throw MalformedResponseException()
        }
        val body = JSONObject().put("sessionSecret", sessionSecret)
        val json = parseObject(call(post(path, body, token = null)))
        val approved = json.optBoolean("approved", false)
        val status = json.optString("status", if (approved) "APPROVED" else "PENDING_APPROVAL")
        val creds = if (approved) {
            try {
                DeviceCredentials(json.getString("deviceId"), json.getString("deviceToken"))
            } catch (e: JSONException) {
                throw MalformedResponseException()
            }
        } else {
            null
        }
        return PairingCompleteResult(approved = approved, status = status, credentials = creds)
    }

    suspend fun cancelPairingSession(sessionId: String, sessionSecret: String) {
        val path = ApiPaths.pairingCancelPath(sessionId)
        call(post(path, JSONObject().put("sessionSecret", sessionSecret), token = null))
    }

    suspend fun pair(code: String, deviceName: String, appVersion: String): DeviceCredentials {
        val json = parseObject(
            call(
                post(
                    "/sms-gateway/devices/pair",
                    JSONObject()
                        .put("pairingCode", code)
                        .put("deviceName", deviceName)
                        .put("manufacturer", Build.MANUFACTURER)
                        .put("model", Build.MODEL)
                        .put("androidVersion", Build.VERSION.RELEASE)
                        .put("appVersion", appVersion),
                    token = null,
                )
            )
        )
        return try {
            DeviceCredentials(json.getString("deviceId"), json.getString("deviceToken"))
        } catch (e: JSONException) {
            throw MalformedResponseException()
        }
    }

    suspend fun heartbeat(
        token: String,
        simAvailable: Boolean,
        selectedSimSlot: Int? = null,
        sims: List<SimOption> = emptyList(),
        lastError: String? = null,
    ): HeartbeatResult {
        val body = JSONObject()
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("manufacturer", Build.MANUFACTURER)
            .put("model", Build.MODEL)
            .put("androidVersion", Build.VERSION.RELEASE)
            .put("simAvailable", simAvailable)
        if (selectedSimSlot != null) body.put("selectedSimSlot", selectedSimSlot)
        if (lastError != null) body.put("lastError", lastError.take(240))
        if (sims.isNotEmpty()) {
            val simArr = JSONArray()
            sims.forEach { s ->
                simArr.put(
                    JSONObject()
                        .put("subId", s.subId)
                        .put("slotIndex", s.slotIndex)
                        .put("label", s.label)
                        .put("carrier", s.carrier ?: "Carrier")
                        .put("isDefaultSms", s.isDefaultSms)
                )
            }
            body.put("simInfo", simArr)
        }
        val json = parseObject(call(post("/sms-gateway/devices/heartbeat", body, token)))
        return HeartbeatResult(json.optInt("pendingCount", 0))
    }

    suspend fun nextJob(token: String): ClaimedJob? {
        val root = parseObject(call(get("/sms-gateway/jobs/next", token)))
        if (root.isNull("job")) return null
        return try {
            val j = root.getJSONObject("job")
            val jobId = j.getString("jobId")
            if (!Ids.isValidJobId(jobId)) throw MalformedResponseException()
            ClaimedJob(
                jobId = jobId,
                to = j.getString("to"),
                body = j.getString("body"),
                purpose = j.optString("purpose", "OTP"),
                expiresAtMs = Instant.parse(j.getString("expiresAt")).toEpochMilli(),
                segmentCount = j.optInt("segmentCount", 1).coerceAtLeast(1),
            )
        } catch (e: JSONException) {
            throw MalformedResponseException()
        } catch (e: DateTimeParseException) {
            throw MalformedResponseException()
        }
    }

    /** Result reports are idempotent on the backend, so transient failures are retried here (3 attempts). */
    suspend fun reportResult(
        token: String,
        jobId: String,
        status: ReportStatus,
        reason: String?,
        simSlotUsed: Int? = null,
    ) {
        val path = try {
            ApiPaths.resultPath(jobId)
        } catch (e: IllegalArgumentException) {
            throw MalformedResponseException()
        }
        val body = JSONObject()
            .put("status", status.name)
            .put("reason", reason ?: JSONObject.NULL)
        if (simSlotUsed != null) {
            body.put("simSlotUsed", simSlotUsed)
        }
        withRetries(maxAttempts = 3) {
            call(post(path, body, token))
        }
    }

    suspend fun revoke(token: String) {
        call(post("/sms-gateway/devices/revoke", JSONObject(), token))
    }

    private suspend fun <T> withRetries(maxAttempts: Int, block: suspend () -> T): T {
        var attempt = 1
        while (true) {
            try {
                return block()
            } catch (e: IOException) {
                if (!isTransient(e) || attempt >= maxAttempts) throw e
                val retryAfterMs = ((e as? ApiException)?.retryAfterSec ?: 0L) * 1000L
                delay(maxOf(Backoff.delayWithJitterMs(attempt), retryAfterMs))
                attempt++
            }
        }
    }

    private fun isTransient(e: IOException): Boolean = when (e) {
        is UnauthorizedException, is ConflictException, is MalformedResponseException -> false
        is ApiException -> e.isRetryable
        else -> true
    }

    private suspend fun call(request: Request): String = withContext(Dispatchers.IO) {
        client.newCall(request).execute().use { response ->
            val text = response.peekBody(MAX_BODY_BYTES).string()
            when {
                response.code == 401 || response.code == 403 -> throw UnauthorizedException()
                response.code == 409 -> throw ConflictException()
                !response.isSuccessful -> throw ApiException(
                    response.code,
                    HttpRetryPolicy.cappedRetryAfter(response.header("Retry-After")?.toLongOrNull()),
                )
                else -> text
            }
        }
    }

    private fun post(path: String, json: JSONObject, token: String?): Request {
        check(ApiPaths.isSafePath(path)) { "unsafe request path" }
        val builder = Request.Builder()
            .url(requireBaseUrl() + path)
            .header("X-Request-Id", UUID.randomUUID().toString())
            .header("User-Agent", "Maygam-SMS-Gateway/${BuildConfig.VERSION_NAME}")
            .post(json.toString().toRequestBody(JSON_TYPE))
        if (token != null) builder.header("Authorization", "Bearer $token")
        return builder.build()
    }

    private fun get(path: String, token: String): Request {
        check(ApiPaths.isSafePath(path)) { "unsafe request path" }
        return Request.Builder()
            .url(requireBaseUrl() + path)
            .header("X-Request-Id", UUID.randomUUID().toString())
            .header("User-Agent", "Maygam-SMS-Gateway/${BuildConfig.VERSION_NAME}")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
    }

    private fun getPublic(path: String): Request {
        check(ApiPaths.isSafePath(path)) { "unsafe request path" }
        return Request.Builder()
            .url(requireBaseUrl() + path)
            .header("X-Request-Id", UUID.randomUUID().toString())
            .header("User-Agent", "Maygam-SMS-Gateway/${BuildConfig.VERSION_NAME}")
            .get()
            .build()
    }

    private fun parseObject(text: String): JSONObject = try {
        JSONObject(text)
    } catch (e: JSONException) {
        throw MalformedResponseException()
    }

    private companion object {
        const val MAX_BODY_BYTES = 64L * 1024L
        val JSON_TYPE = "application/json; charset=utf-8".toMediaType()

        val client: OkHttpClient = OkHttpClient.Builder()
            // Generous timeouts handle Render Free ~60s cold-start wakeups cleanly
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(75, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .callTimeout(90, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .build()
    }
}
