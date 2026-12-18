package com.ariaapp

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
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
        const val ACTION_INCOMING_MESSAGE = "com.ariaapp.INCOMING_MESSAGE"
        const val ACTION_INCOMING_CALL = "com.ariaapp.INCOMING_CALL"

        @Volatile
        var isConnected: Boolean = false
        private val recentNotifications = CopyOnWriteArrayList<CachedNotification>()
        private const val MAX_NOTIFICATIONS = 50

        @Volatile
        private var lastReplyAction: Notification.Action? = null

        @Volatile
        private var lastReplyRemoteInput: RemoteInput? = null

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

        fun sendQuickReply(replyText: String): Boolean {
            val action = lastReplyAction ?: return false
            val remoteInput = lastReplyRemoteInput ?: return false
            return try {
                val intent = Intent()
                val bundle = Bundle().apply {
                    putCharSequence(remoteInput.resultKey, replyText)
                }
                RemoteInput.addResultsToIntent(arrayOf(remoteInput), intent, bundle)
                action.actionIntent.send(null, 0, intent)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        isConnected = true
        try {
            activeNotifications?.forEach { cacheNotification(it, broadcast = false) }
        } catch (_: Exception) {
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        isConnected = false
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        sbn ?: return
        cacheNotification(sbn, broadcast = true)
    }

    private fun cacheNotification(sbn: StatusBarNotification, broadcast: Boolean) {
        val notification = sbn.notification ?: return
        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: ""
        if (title.isBlank() && text.isBlank()) return
        if (sbn.packageName == packageName) return

        val pkg = sbn.packageName ?: ""

        // Capture Direct/Quick Reply RemoteInput if available (WhatsApp, SMS, etc.)
        var hasQuickReply = false
        notification.actions?.forEach { act ->
            val ri = act.remoteInputs?.firstOrNull()
            if (ri != null) {
                lastReplyAction = act
                lastReplyRemoteInput = ri
                hasQuickReply = true
            }
        }

        val entry = CachedNotification(
            packageName = pkg,
            title = title,
            text = text,
            timestamp = sbn.postTime
        )
        recentNotifications.add(0, entry)
        while (recentNotifications.size > MAX_NOTIFICATIONS) {
            recentNotifications.removeAt(recentNotifications.size - 1)
        }

        if (!broadcast) return

        val isCall = notification.category == Notification.CATEGORY_CALL ||
            pkg.contains("dialer", ignoreCase = true) ||
            pkg.contains("incallui", ignoreCase = true)

        if (isCall && text.contains("incoming", ignoreCase = true)) {
            sendBroadcast(Intent(ACTION_INCOMING_CALL).apply {
                setPackage(packageName)
                putExtra("packageName", pkg)
                putExtra("title", title)
                putExtra("text", text)
            })
            return
        }

        val isMessaging = notification.category == Notification.CATEGORY_MESSAGE ||
            pkg.contains("whatsapp", ignoreCase = true) ||
            pkg.contains("messaging", ignoreCase = true) ||
            pkg.contains("mms", ignoreCase = true) ||
            pkg.contains("sms", ignoreCase = true) ||
            hasQuickReply

        if (isMessaging) {
            sendBroadcast(Intent(ACTION_INCOMING_MESSAGE).apply {
                setPackage(packageName)
                putExtra("packageName", pkg)
                putExtra("title", title)
                putExtra("text", text)
                putExtra("hasQuickReply", hasQuickReply)
            })
        }
    }
}
