import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativePermissions } from '../native/AriaNative';

const DENIED_CACHE_KEY = 'aria_permission_denials_v1';

export const PERMISSION_CATALOG = [
  {
    id: 'microphone',
    title: 'Microphone Access',
    purpose: 'Required for real-time voice commands and Gemini Live audio streaming.',
    type: 'runtime',
    androidPermission: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    essential: true,
  },
  {
    id: 'speechRecognition',
    title: 'Speech Recognition',
    purpose: 'Enables on-device speech-to-text recognition fallback.',
    type: 'capability',
  },
  {
    id: 'postNotifications',
    title: 'Notifications',
    purpose: 'Shows persistent Foreground Service status and task alerts.',
    type: 'runtime',
    androidPermission: PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    minSdk: 33,
  },
  {
    id: 'notificationListener',
    title: 'Notification Access',
    purpose: 'Allows ARIA to read incoming WhatsApp or SMS messages when you ask.',
    type: 'manual',
    openSettings: () => NativePermissions.openNotificationListenerSettings(),
  },
  {
    id: 'camera',
    title: 'Camera Access',
    purpose: 'Allows ARIA to open camera capture and control the flashlight torch.',
    type: 'runtime',
    androidPermission: PermissionsAndroid.PERMISSIONS.CAMERA,
  },
  {
    id: 'contacts',
    title: 'Contacts Access',
    purpose: 'Finds contact phone numbers for WhatsApp, calling, and SMS.',
    type: 'runtime',
    androidPermission: PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
  },
  {
    id: 'callPhone',
    title: 'Phone & Calling',
    purpose: 'Initiates phone calls or opens the dialer when requested.',
    type: 'runtime',
    androidPermission: PermissionsAndroid.PERMISSIONS.CALL_PHONE,
  },
  {
    id: 'sendSms',
    title: 'SMS Messaging',
    purpose: 'Prepares and sends SMS messages after your explicit confirmation.',
    type: 'runtime',
    androidPermission: PermissionsAndroid.PERMISSIONS.SEND_SMS,
  },
  {
    id: 'accessibility',
    title: 'Accessibility Service',
    purpose: 'Enables semantic screen reading, clicking, scrolling, and action verification.',
    type: 'manual',
    openSettings: () => NativePermissions.openAccessibilitySettings(),
  },
  {
    id: 'overlay',
    title: 'Display Over Other Apps',
    purpose: 'Renders non-blocking neon edge lighting in Background Mode.',
    type: 'manual',
    openSettings: () => NativePermissions.openOverlaySettings(),
  },
  {
    id: 'foregroundService',
    title: 'Foreground Service & Background Mic',
    purpose: 'Keeps ARIA voice & background tasks running within Android limits.',
    type: 'capability',
  },
  {
    id: 'location',
    title: 'Location Access',
    purpose: 'Improves navigation and location-aware assistance.',
    type: 'runtime',
    androidPermission: PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
  },
  {
    id: 'mediaFiles',
    title: 'Media & File Access',
    purpose: 'Lets ARIA list and manage accessible downloads, documents, and photos.',
    type: 'runtime',
    androidPermission:
      Platform.Version >= 33
        ? PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES
        : PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE,
  },
  {
    id: 'bluetooth',
    title: 'Bluetooth Devices',
    purpose: 'Allows checking and managing Bluetooth audio connections.',
    type: 'runtime',
    androidPermission: PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    minSdk: 31,
  },
  {
    id: 'batteryOptimizationIgnored',
    title: 'Battery Optimization Exemption',
    purpose: 'Helps prevent Android from killing Background Mode prematurely.',
    type: 'manual',
    openSettings: () => NativePermissions.openBatteryOptimizationSettings(),
  },
];

class PermissionManager {
  async getPermissionReport() {
    const nativeStatuses = await NativePermissions.getAllStatuses();
    let denialCache = {};
    try {
      const raw = await AsyncStorage.getItem(DENIED_CACHE_KEY);
      if (raw) denialCache = JSON.parse(raw);
    } catch {
      denialCache = {};
    }

    const items = PERMISSION_CATALOG.map((item) => {
      const granted = Boolean(nativeStatuses[item.id]);
      const cachedState = denialCache[item.id] || null;
      let status = 'denied';
      if (granted) {
        status = item.type === 'manual' ? 'manually_enabled' : 'granted';
      } else if (cachedState === 'never_ask_again') {
        status = 'permanently_denied';
      } else if (cachedState === 'denied') {
        status = 'denied';
      }
      return {
        ...item,
        granted,
        status,
      };
    });

    const summary = {
      granted: items.filter((i) => i.granted).length,
      total: items.length,
      permanentlyDenied: items.filter((i) => i.status === 'permanently_denied').length,
      manualPending: items.filter((i) => i.type === 'manual' && !i.granted).length,
    };

    return { items, summary, raw: nativeStatuses };
  }

  async requestPermissionItem(item) {
    if (item.type === 'manual' && item.openSettings) {
      await item.openSettings();
      return 'opened_settings';
    }
    if (item.type !== 'runtime' || !item.androidPermission) {
      return 'capability';
    }
    if (item.minSdk && Platform.Version < item.minSdk) {
      return 'granted';
    }

    const result = await PermissionsAndroid.request(item.androidPermission, {
      title: `ARIA: ${item.title}`,
      message: item.purpose,
      buttonPositive: 'Allow',
      buttonNegative: 'Deny',
    });

    await this.updateDenialCache(item.id, result);
    if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
      return 'permanently_denied';
    }
    return result === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied';
  }

  async updateDenialCache(id, result) {
    try {
      const raw = await AsyncStorage.getItem(DENIED_CACHE_KEY);
      const cache = raw ? JSON.parse(raw) : {};
      if (result === PermissionsAndroid.RESULTS.GRANTED) {
        delete cache[id];
      } else if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        cache[id] = 'never_ask_again';
      } else {
        cache[id] = 'denied';
      }
      await AsyncStorage.setItem(DENIED_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // ignore storage errors
    }
  }
}

export default new PermissionManager();
