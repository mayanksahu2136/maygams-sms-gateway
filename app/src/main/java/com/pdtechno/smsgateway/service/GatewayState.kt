package com.pdtechno.smsgateway.service

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

enum class GatewayStatus { STOPPED, CONNECTING, CONNECTED, OFFLINE, ERROR }

/** One SMS request for the history list. Contains a masked number and no message body. */
data class HistoryItem(
    val requestId: String,
    val maskedRecipient: String,
    val status: String,
    val reason: String?,
    val timestamp: Long,
)

data class GatewayUiState(
    val status: GatewayStatus = GatewayStatus.STOPPED,
    val statusMessage: String = "Gateway stopped",
    val internetOnline: Boolean = false,
    val backendConnected: Boolean = false,
    val sentCount: Int = 0,
    val failedCount: Int = 0,
    val pendingCount: Int = 0,
    val droppedReports: Int = 0,
    val lastSyncAt: Long? = null,
    val history: List<HistoryItem> = emptyList(),
)

/** Process-wide state shared by the service and the UI. Held in memory only. */
object GatewayState {
    private val _state = MutableStateFlow(GatewayUiState())
    val state: StateFlow<GatewayUiState> = _state.asStateFlow()

    fun edit(transform: (GatewayUiState) -> GatewayUiState) {
        _state.update(transform)
    }
}
