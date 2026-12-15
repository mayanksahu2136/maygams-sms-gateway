package com.maygam.smsgateway.core

import org.junit.Assert.assertEquals
import org.junit.Test

class SendPolicyTest {
    private val today = "2026-12-14"

    private fun request(
        nowMs: Long = 1_000L,
        expiresAtMs: Long = 2_000L,
        to: String = "+919876543210",
        body: String = "Your Maygam verification code is 123456.",
        permission: Boolean = true,
        subs: List<Int> = listOf(3),
        selected: Int? = null,
        counter: DailyCounter = DailyCounter(today, 0),
        limit: Int = 50,
        attempted: Boolean = false,
    ) = SendRequest(
        nowMs = nowMs,
        expiresAtMs = expiresAtMs,
        to = to,
        body = body,
        smsPermissionGranted = permission,
        availableSubIds = subs,
        selectedSubId = selected,
        dailyCounter = counter,
        today = today,
        dailyLimit = limit,
        alreadyAttempted = attempted,
    )

    @Test
    fun validRequestIsSentThroughTheSingleSim() {
        assertEquals(SendDecision.Send(3), SendPolicy.decide(request()))
    }

    @Test
    fun expiredJobIsNeverSentEvenIfEverythingElseIsWrong() {
        val d = SendPolicy.decide(request(nowMs = 2_000L, expiresAtMs = 2_000L, permission = false, to = "bad"))
        assertEquals(SendDecision.Reject(ReportStatus.EXPIRED, "JOB_EXPIRED"), d)
    }

    @Test
    fun invalidRecipientIsCheckedBeforePermission() {
        val d = SendPolicy.decide(request(to = "123", permission = false))
        assertEquals(SendDecision.Reject(ReportStatus.FAILED, "INVALID_RECIPIENT"), d)
    }

    @Test
    fun multipartMessageWithinTenSegmentsIsAllowed() {
        val d = SendPolicy.decide(request(body = "x".repeat(320)))
        assertEquals(SendDecision.Send(3), d)
    }

    @Test
    fun oversizedMessageIsRejected() {
        val d = SendPolicy.decide(request(body = "x".repeat(1601)))
        assertEquals(SendDecision.Reject(ReportStatus.FAILED, "BODY_TOO_LONG"), d)
    }

    @Test
    fun dualSimWithSystemDefaultUsesSystemDefaultWhenExplicitUnset() {
        val d = SendPolicy.decide(request(subs = listOf(3, 4), selected = null).copy(systemDefaultSubId = 4))
        assertEquals(SendDecision.Send(4), d)
    }

    @Test
    fun missingSmsPermissionIsRejectedBeforeSimCheck() {
        val d = SendPolicy.decide(request(permission = false, subs = emptyList()))
        assertEquals(SendDecision.Reject(ReportStatus.FAILED, "SEND_PERMISSION_DENIED"), d)
    }

    @Test
    fun noSimIsRejected() {
        val d = SendPolicy.decide(request(subs = emptyList()))
        assertEquals(SendDecision.Reject(ReportStatus.FAILED, "SIM_UNAVAILABLE"), d)
    }

    @Test
    fun dualSimWithoutSelectionIsRejectedNotGuessed() {
        val d = SendPolicy.decide(request(subs = listOf(3, 4), selected = null))
        assertEquals(SendDecision.Reject(ReportStatus.FAILED, "SIM_NOT_SELECTED"), d)
    }

    @Test
    fun dualSimUsesExplicitSelection() {
        assertEquals(SendDecision.Send(4), SendPolicy.decide(request(subs = listOf(3, 4), selected = 4)))
    }

    @Test
    fun selectedSimThatDisappearedIsNotSilentlyReplacedOnDualSim() {
        val d = SendPolicy.decide(request(subs = listOf(3, 4), selected = 9))
        assertEquals(SendDecision.Reject(ReportStatus.FAILED, "SIM_NOT_SELECTED"), d)
    }

    @Test
    fun singleSimIsUsedEvenWhenSelectionIsStale() {
        assertEquals(SendDecision.Send(3), SendPolicy.decide(request(subs = listOf(3), selected = 9)))
    }

    @Test
    fun dailyLimitBlocksSending() {
        val d = SendPolicy.decide(request(counter = DailyCounter(today, 50), limit = 50))
        assertEquals(SendDecision.Reject(ReportStatus.FAILED, "DAILY_LIMIT"), d)
    }

    @Test
    fun yesterdaysCountDoesNotBlockToday() {
        val d = SendPolicy.decide(request(counter = DailyCounter("2026-12-13", 50), limit = 50))
        assertEquals(SendDecision.Send(3), d)
    }

    @Test
    fun zeroLimitBlocksEverything() {
        assertEquals(SendDecision.Reject(ReportStatus.FAILED, "DAILY_LIMIT"), SendPolicy.decide(request(limit = 0)))
    }

    @Test
    fun jobWithRecordedAttemptIsNeverSentAgain() {
        val d = SendPolicy.decide(request(attempted = true))
        assertEquals(SendDecision.Reject(ReportStatus.UNKNOWN, "PREVIOUS_ATTEMPT_RECORDED"), d)
    }
}
