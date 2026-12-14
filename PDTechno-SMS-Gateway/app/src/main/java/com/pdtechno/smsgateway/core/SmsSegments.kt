package com.pdtechno.smsgateway.core

/**
 * Computes SMS encoding and segment count the way carriers do:
 *  - GSM 03.38 7-bit alphabet: 160 septets per single SMS, 153 per part of a multipart SMS.
 *    Characters in the GSM extension table (^ { } \ [ ~ ] | and the euro sign) cost two septets.
 *  - Anything else falls back to UCS-2: 70 UTF-16 code units per single SMS, 67 per part.
 */
object SmsSegments {

    private const val GSM_BASIC =
        "@£\$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡" +
            "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
    private const val GSM_EXTENSION = "^{}\\[~]|€"

    enum class Encoding { GSM7, UCS2 }

    data class Analysis(val encoding: Encoding, val units: Int, val segments: Int) {
        val isSingleSegment: Boolean get() = segments <= 1
    }

    fun analyze(body: String): Analysis {
        val isGsm7 = body.all { it in GSM_BASIC || it in GSM_EXTENSION }
        return if (isGsm7) {
            var septets = 0
            for (c in body) septets += if (c in GSM_EXTENSION) 2 else 1
            Analysis(Encoding.GSM7, septets, segmentsFor(septets, single = 160, multipart = 153))
        } else {
            Analysis(Encoding.UCS2, body.length, segmentsFor(body.length, single = 70, multipart = 67))
        }
    }

    private fun segmentsFor(units: Int, single: Int, multipart: Int): Int =
        if (units <= single) 1 else (units + multipart - 1) / multipart
}
