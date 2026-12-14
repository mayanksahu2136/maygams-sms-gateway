package com.pdtechno.smsgateway.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.pdtechno.smsgateway.core.DeviceCredentials
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Stores the device token encrypted with an AES-256-GCM key held in the Android Keystore.
 * The key never leaves the Keystore. allowBackup is false, so the ciphertext is not copied to backups.
 */
class CredentialStore(context: Context) {

    private val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun save(deviceId: String, token: String) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        val encrypted = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
        val ok = prefs.edit()
            .putString(K_DEVICE, deviceId)
            .putString(K_IV, Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .putString(K_CIPHER, Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .commit() // synchronous: pairing must be durable before we report success
        check(ok) { "Could not store device credentials" }
    }

    fun load(): DeviceCredentials? {
        val deviceId = prefs.getString(K_DEVICE, null) ?: return null
        val iv = prefs.getString(K_IV, null) ?: return null
        val cipherText = prefs.getString(K_CIPHER, null) ?: return null
        return try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
            val plain = cipher.doFinal(Base64.decode(cipherText, Base64.NO_WRAP))
            DeviceCredentials(deviceId, String(plain, Charsets.UTF_8))
        } catch (e: GeneralSecurityException) {
            // Keystore key lost or invalidated: the phone must be paired again.
            clear()
            null
        } catch (e: IllegalArgumentException) {
            clear() // corrupted Base64
            null
        }
    }

    fun clear() {
        prefs.edit().clear().commit()
    }

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    private companion object {
        const val PREFS = "device_credentials"
        const val K_DEVICE = "device_id"
        const val K_IV = "iv"
        const val K_CIPHER = "ct"
        const val KEY_ALIAS = "pdtechno_sms_gateway_device_key"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
