package com.maygam.smsgateway.database

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Dao
interface SmsActivityDao {
    @Query("SELECT * FROM sms_activity ORDER BY createdAtMs DESC LIMIT 300")
    fun observeAll(): Flow<List<SmsActivityEntity>>

    @Query("SELECT * FROM sms_activity WHERE jobId = :jobId LIMIT 1")
    suspend fun findById(jobId: String): SmsActivityEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: SmsActivityEntity)

    @Query(
        "UPDATE sms_activity SET status = :status, reason = :reason, updatedAtMs = :updatedAtMs, deliveredAtMs = :deliveredAtMs WHERE jobId = :jobId"
    )
    suspend fun updateDelivery(
        jobId: String,
        status: String,
        reason: String?,
        updatedAtMs: Long,
        deliveredAtMs: Long?,
    )

    @Query("DELETE FROM sms_activity")
    suspend fun clearAll()
}

@Dao
interface NotificationDao {
    @Query("SELECT * FROM notifications ORDER BY createdAtMs DESC LIMIT 150")
    fun observeAll(): Flow<List<AppNotificationEntity>>

    @Query("SELECT COUNT(*) FROM notifications WHERE isRead = 0")
    fun observeUnreadCount(): Flow<Int>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(item: AppNotificationEntity)

    @Query("UPDATE notifications SET isRead = 1 WHERE isRead = 0")
    suspend fun markAllRead()

    @Query("DELETE FROM notifications")
    suspend fun clearAll()
}

@Database(
    entities = [SmsActivityEntity::class, AppNotificationEntity::class],
    version = 1,
    exportSchema = false,
)
abstract class MaygamDatabase : RoomDatabase() {
    abstract fun smsActivityDao(): SmsActivityDao
    abstract fun notificationDao(): NotificationDao

    companion object {
        @Volatile
        private var INSTANCE: MaygamDatabase? = null

        fun get(context: Context): MaygamDatabase =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    MaygamDatabase::class.java,
                    "maygam_gateway.db",
                )
                    .fallbackToDestructiveMigration()
                    .build()
                    .also { INSTANCE = it }
            }
    }
}
