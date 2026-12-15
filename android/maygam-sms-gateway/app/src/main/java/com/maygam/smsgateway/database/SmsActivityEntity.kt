package com.maygam.smsgateway.database

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "sms_activity")
data class SmsActivityEntity(
    @PrimaryKey val jobId: String,
    val maskedRecipient: String,
    val purpose: String,
    val status: String,
    val reason: String?,
    val segmentCount: Int,
    val simSlotUsed: Int?,
    val createdAtMs: Long,
    val updatedAtMs: Long,
    val deliveredAtMs: Long? = null,
)
