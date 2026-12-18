package com.ariaapp

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArrayList

data class CachedNotification(
    val packageName: String,
    val title: String,
    val text: String,
    val timestamp: Long
)

class AriaNotificationListenerService : NotificationListenerService() {

    companion object {
        @Volatile
        var isConnected: Boolean = false
        private val recentNotifications = CopyOnWriteArrayList<CachedNotification>()
        private const val MAX_NOTIFICATIONS = 50

        fun getRecentNotificationsJson(packageFilter: String? = null): String {
            val arr = JSONArray()
            for (item in recentNotifications) {
                if (!packageFilter.isNullOrBlank() &&
                    !item.packageName.contains(packageFilter, ignoreCase = true)
                ) {
                    continue
                }
                val obj = JSONObject()
                obj.put("packageName", item.packageName)
                obj.put("title", item.title)
                obj.put("text", item.text)
                obj.put("timestamp", item.timestamp)
                arr.put(obj)
            }
            return arr.toString()
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        isConnected = true
        try {
            activeNotifications?.forEach { cacheNotification(it) }
        } catch (_: Exception) {
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        isConnected = false
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return
        cacheNotification(sbn)
    }

    private fun cacheNotification(sbn: StatusBarNotification) {
        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: ""
        if (title.isBlank() && text.isBlank()) return
        if (sbn.packageName == packageName) return

        val entry = CachedNotification(
            packageName = sbn.packageName ?: "",
            title = title,
            text = text,
            timestamp = sbn.postTime
        )
        recentNotifications.add(0, entry)
        while (recentNotifications.size > MAX_NOTIFICATIONS) {
            recentNotifications.removeAt(recentNotifications.size - 1)
        }
    }
}
