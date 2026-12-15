package com.maygam.smsgateway.core

/** Builds request paths. Only validated IDs ever reach a path, so credentials are never sent to crafted URLs. */
object ApiPaths {
    private const val PREFIX = "/sms-gateway/"

    /** Throws IllegalArgumentException for a malformed job ID. */
    fun resultPath(jobId: String): String {
        require(Ids.isValidJobId(jobId)) { "malformed job id" }
        return "/sms-gateway/jobs/$jobId/result"
    }

    fun pairingCompletePath(sessionId: String): String {
        require(Ids.isValidJobId(sessionId)) { "malformed pairing session id" }
        return "/sms-gateway/pairing-sessions/$sessionId/complete"
    }

    fun pairingCancelPath(sessionId: String): String {
        require(Ids.isValidJobId(sessionId)) { "malformed pairing session id" }
        return "/sms-gateway/pairing-sessions/$sessionId/cancel"
    }

    /** True for a fixed gateway or health path made only of safe ASCII characters with no traversal. */
    fun isSafePath(path: String): Boolean {
        val allowedPrefix = path == "/health" || path == "/ready" || path.startsWith(PREFIX)
        return allowedPrefix &&
            !path.contains("..") &&
            path.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '/' || it == '-' || it == '_' }
    }
}
