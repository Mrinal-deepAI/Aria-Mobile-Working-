package com.ariaapp

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class AriaSecureStorageModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AriaSecureStorage"

    private fun getEncryptedPrefs(): SharedPreferences {
        val context: Context = reactApplicationContext
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        return EncryptedSharedPreferences.create(
            context,
            "aria_secure_vault",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    @ReactMethod
    fun setItem(key: String, value: String, promise: Promise) {
        try {
            getEncryptedPrefs().edit().putString(key, value).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SECURE_STORAGE_WRITE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getItem(key: String, promise: Promise) {
        try {
            val value = getEncryptedPrefs().getString(key, null)
            promise.resolve(value)
        } catch (e: Exception) {
            promise.reject("SECURE_STORAGE_READ_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun removeItem(key: String, promise: Promise) {
        try {
            getEncryptedPrefs().edit().remove(key).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SECURE_STORAGE_DELETE_ERROR", e.message, e)
        }
    }
}
