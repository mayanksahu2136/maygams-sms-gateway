package com.maygam.smsgateway.database

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "notifications")
data class AppNotificationEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    val title: String,
    val message: String,
    val severity: String, // INFO, SUCCESS, WARNING, ERROR
    val category: String, // PAIRING, SMS, NETWORK, SYSTEM
    val createdAtMs: Long,
    val isRead: Boolean = false,
)
