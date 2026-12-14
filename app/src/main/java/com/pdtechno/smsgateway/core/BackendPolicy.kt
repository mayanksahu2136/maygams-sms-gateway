package com.pdtechno.smsgateway.core

import java.net.URI
import java.net.URISyntaxException

/**
 * The device bearer token may only ever be sent to the approved PDTechno backend.
 * The URL is not user-editable in the app.
 */
object BackendPolicy {
    const val APPROVED_HOST = "pdtechno-backend.onrender.com"
    const val APPROVED_BASE_URL = "https://pdtechno-backend.onrender.com/api/v1"

    /** Returns null when [url] points at the approved base URL, otherwise a short rejection code. */
    fun rejectionReason(url: String): String? {
        val uri = try {
            URI(url.trim())
        } catch (e: URISyntaxException) {
            return "INVALID_URL"
        }
        return when {
            uri.scheme?.lowercase() != "https" -> "NOT_HTTPS"
            uri.rawUserInfo != null -> "CREDENTIALS_IN_URL"
            uri.host?.lowercase() != APPROVED_HOST -> "HOST_NOT_APPROVED"
            uri.port != -1 && uri.port != 443 -> "PORT_NOT_APPROVED"
            uri.rawQuery != null || uri.rawFragment != null -> "QUERY_NOT_ALLOWED"
            uri.path.trimEnd('/') != "/api/v1" -> "PATH_NOT_APPROVED"
            else -> null
        }
    }

    fun isApproved(url: String): Boolean = rejectionReason(url) == null
}
