import { NativeModules, NativeEventEmitter } from 'react-native';

const {
  AriaSecureStorage,
  AriaPermission,
  AriaDeviceControl,
  AriaLiveAudio,
  AriaBackground,
  AriaMediaProjection,
} = NativeModules;

export const ariaAudioEmitter = AriaLiveAudio
  ? new NativeEventEmitter(AriaLiveAudio)
  : null;

export const ariaBackgroundEmitter = AriaBackground
  ? new NativeEventEmitter(AriaBackground)
  : null;

export const SecureVault = {
  setItem: (key, value) => AriaSecureStorage.setItem(key, String(value)),
  getItem: (key) => AriaSecureStorage.getItem(key),
  removeItem: (key) => AriaSecureStorage.removeItem(key),
};

export const NativePermissions = {
  getAllStatuses: () => AriaPermission.getAllPermissionStatuses(),
  openOverlaySettings: () => AriaPermission.openOverlaySettings(),
  openAccessibilitySettings: () => AriaPermission.openAccessibilitySettings(),
  openNotificationListenerSettings: () =>
    AriaPermission.openNotificationListenerSettings(),
  openBatteryOptimizationSettings: () =>
    AriaPermission.openBatteryOptimizationSettings(),
  openAppDetailsSettings: () => AriaPermission.openAppDetailsSettings(),
};

export const NativeDeviceControl = {
  openApp: (appQuery) => AriaDeviceControl.openApp(appQuery),
  getInstalledApps: async () => {
    const raw = await AriaDeviceControl.getInstalledApps();
    return JSON.parse(raw);
  },
  searchContacts: async (query) => {
    const raw = await AriaDeviceControl.searchContacts(query);
    return JSON.parse(raw);
  },
  openWhatsAppChat: (phoneNumber, contactName, message, autoSend = false) =>
    AriaDeviceControl.openWhatsAppChat(
      phoneNumber || '',
      contactName || '',
      message || '',
      Boolean(autoSend),
    ),
  openYouTube: (query, videoUrl = '', autoPlay = true) =>
    AriaDeviceControl.openYouTube(query || '', videoUrl || '', Boolean(autoPlay)),
  openInstagram: (username = '') => AriaDeviceControl.openInstagram(username),
  openMapsNavigation: (destination) =>
    AriaDeviceControl.openMapsNavigation(destination),
  makePhoneCall: (phoneNumber, directCall = false) =>
    AriaDeviceControl.makePhoneCall(phoneNumber, directCall),
  sendSms: (phoneNumber, message, directSend = false) =>
    AriaDeviceControl.sendSms(phoneNumber, message, directSend),
  openCameraCapture: (actionType = 'open') =>
    AriaDeviceControl.openCameraCapture(actionType || 'open'),
  setFlashlight: (enabled) => AriaDeviceControl.setFlashlight(Boolean(enabled)),
  setSpeakerphone: (enabled) => AriaDeviceControl.setSpeakerphone(Boolean(enabled)),
  openChrome: (urlOrQuery = '') => AriaDeviceControl.openChrome(urlOrQuery || ''),
  openSpotify: (query = '') => AriaDeviceControl.openSpotify(query || ''),
  adjustVolume: (direction) => AriaDeviceControl.adjustVolume(direction),
  mediaControl: (action) => AriaDeviceControl.mediaControl(action),
  openSystemSettings: (settingType) =>
    AriaDeviceControl.openSystemSettings(settingType),
  getDeviceStatus: () => AriaDeviceControl.getDeviceStatus(),
  getRecentNotifications: async (packageFilter = null) => {
    const raw = await AriaDeviceControl.getRecentNotifications(packageFilter);
    return JSON.parse(raw);
  },
  sendNotificationQuickReply: (replyText) =>
    AriaDeviceControl.sendNotificationQuickReply(replyText || ''),
  handleIncomingCallAction: (action, useSpeaker = false) =>
    AriaDeviceControl.handleIncomingCallAction(action || 'answer', Boolean(useSpeaker)),
  getScreenContent: async () => {
    const raw = await AriaDeviceControl.getScreenContent();
    return JSON.parse(raw);
  },
  performScreenAction: (action, target = '') =>
    AriaDeviceControl.performScreenAction(action, target),
  listAccessibleFiles: async (folderName = 'downloads') => {
    const raw = await AriaDeviceControl.listAccessibleFiles(folderName);
    return JSON.parse(raw);
  },
};

export const NativeLiveAudio = {
  connectLiveSession: (
    apiKey,
    bridgeUrl,
    modelName,
    voiceName,
    systemInstruction,
    toolsJson,
  ) =>
    AriaLiveAudio.connectLiveSession(
      apiKey || '',
      bridgeUrl || '',
      modelName || 'gemini-3.1-flash-live-preview',
      voiceName || 'Aoede',
      systemInstruction || '',
      toolsJson || '[]',
    ),
  sendToolResponse: (callId, name, outputObj) =>
    AriaLiveAudio.sendToolResponse(
      callId,
      name,
      typeof outputObj === 'string' ? outputObj : JSON.stringify(outputObj),
    ),
  disconnectLiveSession: () => AriaLiveAudio.disconnectLiveSession(),
  startNativeSpeechRecognition: (languageTag = 'bn-IN') =>
    AriaLiveAudio.startNativeSpeechRecognition(languageTag),
  stopNativeSpeechRecognition: () =>
    AriaLiveAudio.stopNativeSpeechRecognition(),
  playBase64Pcm24k: (b64) => AriaLiveAudio.playBase64Pcm24k(b64),
  speakViaGeminiLive: (apiKey, modelName, voiceName, text) =>
    AriaLiveAudio.speakViaGeminiLive(
      apiKey || '',
      modelName || 'gemini-3.1-flash-live-preview',
      voiceName || 'Aoede',
      text || '',
    ),
  stopAudioPlayback: () => AriaLiveAudio.stopAudioPlayback(),
};

export const NativeBackground = {
  startBackgroundMode: (edgeEnabled = true, intensity = 1.0) =>
    AriaBackground.startBackgroundMode(edgeEnabled, intensity),
  stopBackgroundMode: () => AriaBackground.stopBackgroundMode(),
  updateEdgeLighting: (edgeEnabled, intensity) =>
    AriaBackground.updateEdgeLighting(edgeEnabled, intensity),
  updateFloatingTasks: (planJson) =>
    AriaBackground.updateFloatingTasks(planJson),
  minimizeAppToBackground: () => AriaBackground.minimizeAppToBackground(),
  startForegroundWakeWord: () => AriaBackground.startForegroundWakeWord(),
  stopForegroundWakeWord: () => AriaBackground.stopForegroundWakeWord(),
  getStatus: () => AriaBackground.getStatus(),
};

export const NativeScreenCapture = {
  isReady: () => AriaMediaProjection.isReady(),
  requestPermission: () => AriaMediaProjection.requestPermission(),
  captureBase64: () => AriaMediaProjection.captureScreenBase64(),
  stop: () => AriaMediaProjection.stop(),
};
