package com.maygam.smsgateway.core

import java.net.URI
import java.net.URISyntaxException

/**
 * Enforces strict pinning of the configured Maygam SMS Gateway backend URL.
 * The backend base URL is supplied at build time via BuildConfig.MAYGAM_BACKEND_URL;
 * when left empty, the app enters an explicit "Backend not configured" state and refuses
 * to make any network request or fall back to any other host.
 */
object BackendPolicy {

    /** Validates the build-configured base URL itself. Returns null when valid. */
    fun configurationError(configuredBaseUrl: String): String? {
        val trimmed = configuredBaseUrl.trim()
        if (trimmed.isEmpty()) return "BACKEND_NOT_CONFIGURED"
        val uri = try {
            URI(trimmed)
        } catch (_: URISyntaxException) {
            return "INVALID_URL"
        }
        return validateBaseUri(uri)
    }

    /** Extracts the normalized lowercase hostname from a valid configured URL, else null. */
    fun extractHost(configuredBaseUrl: String): String? {
        if (configurationError(configuredBaseUrl) != null) return null
        return try {
            URI(configuredBaseUrl.trim()).host?.lowercase()?.takeIf { it.isNotEmpty() }
        } catch (_: URISyntaxException) {
            null
        }
    }

    /** Returns null when [url] matches the pinned [approvedBaseUrl], otherwise a short rejection code. */
    fun rejectionReason(url: String, approvedBaseUrl: String): String? {
        configurationError(approvedBaseUrl)?.let { return it }
        val approvedHost = extractHost(approvedBaseUrl) ?: return "BACKEND_NOT_CONFIGURED"

        val uri = try {
            URI(url.trim())
        } catch (_: URISyntaxException) {
            return "INVALID_URL"
        }
        return when {
            uri.scheme?.lowercase() != "https" -> "NOT_HTTPS"
            uri.rawUserInfo != null -> "CREDENTIALS_IN_URL"
            uri.host?.lowercase() != approvedHost -> "HOST_NOT_APPROVED"
            uri.port != -1 && uri.port != 443 -> "PORT_NOT_APPROVED"
            uri.rawQuery != null || uri.rawFragment != null -> "QUERY_NOT_ALLOWED"
            uri.path?.trimEnd('/') != "/api/v1" -> "PATH_NOT_APPROVED"
            else -> null
        }
    }

    fun isApproved(url: String, approvedBaseUrl: String): Boolean =
        rejectionReason(url, approvedBaseUrl) == null

    private fun validateBaseUri(uri: URI): String? = when {
        uri.scheme?.lowercase() != "https" -> "NOT_HTTPS"
        uri.rawUserInfo != null -> "CREDENTIALS_IN_URL"
        uri.host.isNullOrBlank() -> "HOST_MISSING"
        uri.port != -1 && uri.port != 443 -> "PORT_NOT_APPROVED"
        uri.rawQuery != null || uri.rawFragment != null -> "QUERY_NOT_ALLOWED"
        uri.path?.trimEnd('/') != "/api/v1" -> "PATH_NOT_APPROVED"
        else -> null
    }
}
