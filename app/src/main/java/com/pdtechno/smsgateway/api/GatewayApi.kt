package com.pdtechno.smsgateway.api

import com.pdtechno.smsgateway.BuildConfig
import com.pdtechno.smsgateway.core.ApiException
import com.pdtechno.smsgateway.core.ApiPaths
import com.pdtechno.smsgateway.core.Backoff
import com.pdtechno.smsgateway.core.BackendPolicy
import com.pdtechno.smsgateway.core.ClaimedJob
import com.pdtechno.smsgateway.core.ConflictException
import com.pdtechno.smsgateway.core.DeviceCredentials
import com.pdtechno.smsgateway.core.HttpRetryPolicy
import com.pdtechno.smsgateway.core.Ids
import com.pdtechno.smsgateway.core.MalformedResponseException
import com.pdtechno.smsgateway.core.ReportStatus
import com.pdtechno.smsgateway.core.UnauthorizedException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import java.time.format.DateTimeParseException
import java.util.UUID
import java.util.concurrent.TimeUnit

data class HeartbeatResult(val pendingCount: Int)

/**
 * HTTPS client for the routes in API_CONTRACT.md.
 *  - Base URL fixed to the approved backend (BackendPolicy). Paths are checked by ApiPaths before any request.
 *  - Redirects are not followed, so the bearer token cannot be moved to another host.
 *  - Job IDs from the backend are validated before use; malformed ones are rejected as MalformedResponseException.
 *  - Response bodies are never logged: they can contain OTP text.
 *  - Retries: only result reports (idempotent) are retried here, 3 attempts, on transient errors only.
 *    Heartbeat and claim are not retried here; the polling loop backs off instead.
 */
class GatewayApi {

    private val base: String = BackendPolicy.APPROVED_BASE_URL.also {
        check(BackendPolicy.isApproved(it)) { "Approved backend URL is misconfigured" }
    }

    suspend fun pair(code: String, deviceName: String, appVersion: String): DeviceCredentials {
        val json = parseObject(
            call(
                post(
                    "/sms-gateway/devices/pair",
                    JSONObject().put("pairingCode", code).put("deviceName", deviceName).put("appVersion", appVersion),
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

    suspend fun heartbeat(token: String, simAvailable: Boolean): HeartbeatResult {
        val body = JSONObject()
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("simAvailable", simAvailable)
        val json = parseObject(call(post("/sms-gateway/devices/heartbeat", body, token)))
        return HeartbeatResult(json.optInt("pendingCount", 0))
    }

    /** Returns the job leased to this device, or null when nothing is pending. Malformed job IDs are rejected. */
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
            )
        } catch (e: JSONException) {
            throw MalformedResponseException()
        } catch (e: DateTimeParseException) {
            throw MalformedResponseException()
        }
    }

    /** Result reports are idempotent on the backend, so transient failures are retried here (3 attempts). */
    suspend fun reportResult(token: String, jobId: String, status: ReportStatus, reason: String?) {
        val path = try {
            ApiPaths.resultPath(jobId)
        } catch (e: IllegalArgumentException) {
            throw MalformedResponseException()
        }
        val body = JSONObject().put("status", status.name).put("reason", reason ?: JSONObject.NULL)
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
                delay(maxOf(Backoff.delayMs(attempt), retryAfterMs))
                attempt++
            }
        }
    }

    /** 401/403, 409, malformed responses and non-retryable 4xx are never retried. Network failures and 408/429/5xx are. */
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
            .url(base + path)
            .header("X-Request-Id", UUID.randomUUID().toString())
            .header("User-Agent", "PDTechno-SMS-Gateway/${BuildConfig.VERSION_NAME}")
            .post(json.toString().toRequestBody(JSON_TYPE))
        if (token != null) builder.header("Authorization", "Bearer $token")
        return builder.build()
    }

    private fun get(path: String, token: String): Request {
        check(ApiPaths.isSafePath(path)) { "unsafe request path" }
        return Request.Builder()
            .url(base + path)
            .header("X-Request-Id", UUID.randomUUID().toString())
            .header("Authorization", "Bearer $token")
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
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            .callTimeout(30, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .build()
    }
}
