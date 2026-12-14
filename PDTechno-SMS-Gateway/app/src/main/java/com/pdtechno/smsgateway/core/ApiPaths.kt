package com.pdtechno.smsgateway.core

/** Builds request paths. Only validated job IDs ever reach a path, so a bearer token cannot be sent to a crafted URL. */
object ApiPaths {
    private const val PREFIX = "/sms-gateway/"

    /** Throws IllegalArgumentException for a malformed job ID. */
    fun resultPath(jobId: String): String {
        require(Ids.JOB_ID.matches(jobId)) { "malformed job id" }
        return "/sms-gateway/jobs/$jobId/result"
    }

    /** True for a fixed gateway path made only of ASCII letters, digits, '/', '-' and '_', with no traversal. */
    fun isSafePath(path: String): Boolean =
        path.startsWith(PREFIX) &&
            !path.contains("..") &&
            path.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '/' || it == '-' || it == '_' }
}
