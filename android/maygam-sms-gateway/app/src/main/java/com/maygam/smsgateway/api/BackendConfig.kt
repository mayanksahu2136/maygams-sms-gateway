package com.maygam.smsgateway.api

import com.maygam.smsgateway.BuildConfig
import com.maygam.smsgateway.core.BackendPolicy

/** Runtime wrapper around the build-time configured Maygam backend URL (`BuildConfig.MAYGAM_BACKEND_URL`). */
object BackendConfig {
    val rawConfiguredUrl: String
        get() = BuildConfig.MAYGAM_BACKEND_URL.trim()

    val configError: String?
        get() = BackendPolicy.configurationError(rawConfiguredUrl)

    val isConfigured: Boolean
        get() = configError == null

    val baseUrlOrNull: String?
        get() = if (isConfigured) rawConfiguredUrl.trimEnd('/') else null

    val hostOrNull: String?
        get() = BackendPolicy.extractHost(rawConfiguredUrl)
}
