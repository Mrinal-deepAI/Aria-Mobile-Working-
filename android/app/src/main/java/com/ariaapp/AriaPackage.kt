package com.ariaapp

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class AriaPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(
            AriaSecureStorageModule(reactContext),
            AriaPermissionModule(reactContext),
            AriaDeviceControlModule(reactContext),
            AriaLiveAudioModule(reactContext),
            AriaBackgroundModule(reactContext),
            AriaMediaProjectionModule(reactContext)
        )
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return listOf(AriaAvatarViewManager())
    }
}
