package com.ariaapp

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Rect
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONArray
import org.json.JSONObject

class AriaAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: AriaAccessibilityService? = null

        @Volatile
        var currentForegroundPackage: String = ""
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onDestroy() {
        super.onDestroy()
        if (instance === this) {
            instance = null
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        event ?: return
        val pkg = event.packageName?.toString()
        if (!pkg.isNullOrBlank()) {
            currentForegroundPackage = pkg
        }
    }

    override fun onInterrupt() {
        // Required override
    }

    fun getScreenTreeJson(maxNodes: Int = 80): JSONObject {
        val root = rootInActiveWindow
        val result = JSONObject()
        if (root == null) {
            result.put("available", false)
            result.put("packageName", currentForegroundPackage)
            result.put("elements", JSONArray())
            return result
        }

        val elements = JSONArray()
        val pkg = root.packageName?.toString() ?: currentForegroundPackage
        collectNodes(root, elements, maxNodes, 0)

        result.put("available", true)
        result.put("packageName", pkg)
        result.put("elementCount", elements.length())
        result.put("elements", elements)
        return result
    }

    private fun collectNodes(
        node: AccessibilityNodeInfo?,
        out: JSONArray,
        maxNodes: Int,
        depth: Int
    ) {
        if (node == null || out.length() >= maxNodes || depth > 14) return
        val text = node.text?.toString()?.trim() ?: ""
        val desc = node.contentDescription?.toString()?.trim() ?: ""
        val viewId = node.viewIdResourceName ?: ""
        val clickable = node.isClickable
        val editable = node.isEditable
        val scrollable = node.isScrollable

        if (text.isNotEmpty() || desc.isNotEmpty() || clickable || editable || scrollable) {
            val rect = Rect()
            node.getBoundsInScreen(rect)
            if (rect.width() > 0 && rect.height() > 0) {
                val item = JSONObject()
                if (text.isNotEmpty()) item.put("text", text)
                if (desc.isNotEmpty()) item.put("description", desc)
                if (viewId.isNotEmpty()) item.put("viewId", viewId)
                item.put("className", node.className?.toString()?.substringAfterLast('.') ?: "")
                item.put("clickable", clickable)
                item.put("editable", editable)
                item.put("scrollable", scrollable)
                item.put("centerX", rect.centerX())
                item.put("centerY", rect.centerY())
                out.put(item)
            }
        }

        for (i in 0 until node.childCount) {
            if (out.length() >= maxNodes) break
            collectNodes(node.getChild(i), out, maxNodes, depth + 1)
        }
    }

    fun clickByText(query: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = findNodeByText(root, query) ?: return false
        var clickableNode: AccessibilityNodeInfo? = target
        while (clickableNode != null && !clickableNode.isClickable) {
            clickableNode = clickableNode.parent
        }
        if (clickableNode != null && clickableNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true
        }
        val rect = Rect()
        target.getBoundsInScreen(rect)
        if (rect.width() > 0 && rect.height() > 0) {
            return tapAt(rect.centerX().toFloat(), rect.centerY().toFloat())
        }
        return false
    }

    private fun findNodeByText(node: AccessibilityNodeInfo?, query: String): AccessibilityNodeInfo? {
        if (node == null) return null
        val text = node.text?.toString() ?: ""
        val desc = node.contentDescription?.toString() ?: ""
        if (text.contains(query, ignoreCase = true) || desc.contains(query, ignoreCase = true)) {
            return node
        }
        for (i in 0 until node.childCount) {
            val found = findNodeByText(node.getChild(i), query)
            if (found != null) return found
        }
        return null
    }

    fun tapAt(x: Float, y: Float): Boolean {
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0, 80)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        return dispatchGesture(gesture, null, null)
    }

    fun scrollScreen(direction: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val scrollable = findScrollableNode(root)
        if (scrollable != null) {
            val action = if (direction.equals("up", ignoreCase = true) ||
                direction.equals("backward", ignoreCase = true)
            ) {
                AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            } else {
                AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            }
            if (scrollable.performAction(action)) return true
        }

        val dm = resources.displayMetrics
        val cx = dm.widthPixels / 2f
        val startY = if (direction.equals("up", ignoreCase = true)) dm.heightPixels * 0.3f else dm.heightPixels * 0.72f
        val endY = if (direction.equals("up", ignoreCase = true)) dm.heightPixels * 0.72f else dm.heightPixels * 0.3f
        val path = Path().apply {
            moveTo(cx, startY)
            lineTo(cx, endY)
        }
        val stroke = GestureDescription.StrokeDescription(path, 0, 320)
        return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    }

    private fun findScrollableNode(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isScrollable) return node
        for (i in 0 until node.childCount) {
            val found = findScrollableNode(node.getChild(i))
            if (found != null) return found
        }
        return null
    }

    fun typeTextInFocusedField(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: findEditableNode(root) ?: return false
        val rect = Rect()
        target.getBoundsInScreen(rect)
        if (!target.isFocused && rect.width() > 0 && rect.height() > 0) {
            tapAt(rect.centerX().toFloat(), rect.centerY().toFloat())
        }
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
    }

    private fun findEditableNode(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        if (node.isEditable) return node
        for (i in 0 until node.childCount) {
            val found = findEditableNode(node.getChild(i))
            if (found != null) return found
        }
        return null
    }

    fun navigateGlobal(action: String): Boolean {
        return when (action.lowercase()) {
            "back" -> performGlobalAction(GLOBAL_ACTION_BACK)
            "home" -> performGlobalAction(GLOBAL_ACTION_HOME)
            "recents" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
            "notifications" -> performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)
            else -> false
        }
    }

    fun clickFirstYouTubeVideo(): Boolean {
        val root = rootInActiveWindow ?: return false
        val pkg = root.packageName?.toString() ?: ""
        if (!pkg.contains("youtube", ignoreCase = true)) return false

        val candidate = findYouTubeVideoCandidate(root) ?: return false
        var clickable: AccessibilityNodeInfo? = candidate
        while (clickable != null && !clickable.isClickable) {
            clickable = clickable.parent
        }
        if (clickable != null && clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true
        }
        val rect = Rect()
        candidate.getBoundsInScreen(rect)
        return if (rect.width() > 0 && rect.height() > 0) {
            tapAt(rect.centerX().toFloat(), rect.centerY().toFloat())
        } else {
            false
        }
    }

    private fun findYouTubeVideoCandidate(node: AccessibilityNodeInfo?): AccessibilityNodeInfo? {
        if (node == null) return null
        val desc = node.contentDescription?.toString() ?: ""
        val viewId = node.viewIdResourceName ?: ""
        val rect = Rect()
        node.getBoundsInScreen(rect)

        // YouTube video cards in search results are large clickable items below the top search/filter bar
        val isBelowTopBar = rect.top > 260 && rect.width() > 300 && rect.height() > 140
        val looksLikeVideo =
            viewId.contains("thumbnail", ignoreCase = true) ||
            (node.isClickable && isBelowTopBar && desc.length > 15 &&
                !desc.contains("Search", ignoreCase = true) &&
                !desc.contains("Filter", ignoreCase = true) &&
                !desc.contains("Shorts", ignoreCase = true))

        if (looksLikeVideo) return node

        for (i in 0 until node.childCount) {
            val found = findYouTubeVideoCandidate(node.getChild(i))
            if (found != null) return found
        }
        return null
    }

    fun isYouTubePlayerActive(): Boolean {
        val root = rootInActiveWindow ?: return false
        val pkg = root.packageName?.toString() ?: ""
        if (!pkg.contains("youtube", ignoreCase = true)) return false
        return hasNodeMatching(root) { n ->
            val id = n.viewIdResourceName ?: ""
            val desc = n.contentDescription?.toString() ?: ""
            id.contains("player_view", ignoreCase = true) ||
                id.contains("watch_player", ignoreCase = true) ||
                desc.contains("Pause video", ignoreCase = true) ||
                desc.contains("Play video", ignoreCase = true)
        }
    }

    fun findWhatsAppMessageInput(): AccessibilityNodeInfo? {
        val root = rootInActiveWindow ?: return null
        val pkg = root.packageName?.toString() ?: ""
        if (!pkg.contains("whatsapp", ignoreCase = true)) return null
        return findNodeMatching(root) { n ->
            val id = n.viewIdResourceName ?: ""
            (id.endsWith(":id/entry") || n.isEditable) && n.isFocusable
        }
    }

    fun setWhatsAppMessageText(message: String): Boolean {
        val input = findWhatsAppMessageInput() ?: return false
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, message)
        }
        input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        val updated = findWhatsAppMessageInput()
        return updated?.text?.toString()?.contains(message) == true
    }

    fun verifyWhatsAppMessageCleared(): Boolean {
        val input = findWhatsAppMessageInput() ?: return false
        val current = input.text?.toString()?.trim() ?: ""
        return current.isEmpty() || current == "Message"
    }

    fun clickWhatsAppSendButton(): Boolean {
        val root = rootInActiveWindow ?: return false
        val pkg = root.packageName?.toString() ?: ""
        if (!pkg.contains("whatsapp", ignoreCase = true)) return false

        val sendNode = findNodeMatching(root) { n ->
            val id = n.viewIdResourceName ?: ""
            val desc = n.contentDescription?.toString() ?: ""
            id.endsWith(":id/send") || (n.isClickable && desc.equals("Send", ignoreCase = true))
        } ?: return false

        if (sendNode.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true
        }
        val rect = Rect()
        sendNode.getBoundsInScreen(rect)
        return if (rect.width() > 0 && rect.height() > 0) {
            tapAt(rect.centerX().toFloat(), rect.centerY().toFloat())
        } else {
            false
        }
    }

    private fun hasNodeMatching(
        node: AccessibilityNodeInfo?,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): Boolean = findNodeMatching(node, predicate) != null

    private fun findNodeMatching(
        node: AccessibilityNodeInfo?,
        predicate: (AccessibilityNodeInfo) -> Boolean
    ): AccessibilityNodeInfo? {
        if (node == null) return null
        if (predicate(node)) return node
        for (i in 0 until node.childCount) {
            val found = findNodeMatching(node.getChild(i), predicate)
            if (found != null) return found
        }
        return null
    }
}
