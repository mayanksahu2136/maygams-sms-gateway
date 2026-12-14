package com.pdtechno.smsgateway.core

/** The two values that must change together. Stored as raw strings, exactly as persisted. */
data class AttemptState(val attemptedRaw: String?, val dailyRaw: String?)

/**
 * Atomic read-modify-write. Implementations must apply [transform] to the current state and commit the result
 * in ONE transaction, returning the committed state. If the commit fails they must throw and leave the stored
 * state unchanged. The DataStore implementation in SettingsRepository does this with a single edit().
 */
interface AttemptStore {
    suspend fun transact(transform: (AttemptState) -> AttemptState): AttemptState
}

sealed class RecordResult {
    /** The attempt and the daily counter were committed together. The caller may hand the SMS to the carrier. */
    object Recorded : RecordResult()

    /** Nothing was recorded and the SMS must NOT be sent. [status] is what the job is reported as. */
    data class Refused(val status: ReportStatus, val reason: String) : RecordResult()
}

object AttemptRecorder {
    /**
     * Records the attempt and increments the daily counter in one transaction. Inside the transaction it re-checks:
     *  - the job was not attempted before (UNKNOWN, PREVIOUS_ATTEMPT_RECORDED)
     *  - the daily limit is not reached (FAILED, DAILY_LIMIT)
     *  - the job has not expired (FAILED, EXPIRED_BEFORE_SEND)
     * Any exception from [store] propagates. The caller must then NOT send the SMS.
     */
    suspend fun record(
        store: AttemptStore,
        jobId: String,
        nowMs: Long,
        expiresAtMs: Long,
        today: String,
        dailyLimit: Int,
    ): RecordResult {
        var outcome: RecordResult? = null
        store.transact { state ->
            val ids = AttemptLog.decode(state.attemptedRaw)
            val counter = DailyCounter.parse(state.dailyRaw)
            when {
                jobId in ids -> {
                    outcome = RecordResult.Refused(ReportStatus.UNKNOWN, "PREVIOUS_ATTEMPT_RECORDED")
                    state
                }
                nowMs >= expiresAtMs -> {
                    outcome = RecordResult.Refused(ReportStatus.FAILED, "EXPIRED_BEFORE_SEND")
                    state
                }
                counter.countFor(today) >= dailyLimit -> {
                    outcome = RecordResult.Refused(ReportStatus.FAILED, "DAILY_LIMIT")
                    state
                }
                else -> {
                    outcome = RecordResult.Recorded
                    AttemptState(
                        attemptedRaw = AttemptLog.encode(AttemptLog.add(ids, jobId)),
                        dailyRaw = counter.incremented(today).serialize(),
                    )
                }
            }
        }
        // If the store never ran the transform, fail loudly: the caller treats any exception as "do not send".
        return outcome ?: throw IllegalStateException("attempt transaction did not run")
    }
}
