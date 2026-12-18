import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeDeviceControl } from '../native/AriaNative';
import MemoryService from './MemoryService';
import GeminiService from './GeminiService';
import { createExecutionPlan, PLAN_STATUS } from './TaskPlanner';

const TASK_LOGS_KEY = 'aria_task_execution_logs_v1';

export const TASK_STATES = {
  IDLE: 'Idle',
  LISTENING: 'Listening',
  SPEECH_DETECTED: 'SpeechDetected',
  UNDERSTANDING: 'Understanding',
  PLANNING: 'Planning',
  EXECUTING: 'Executing',
  VERIFYING: 'Verifying',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  WAITING_FOR_CONFIRMATION: 'WaitingForConfirmation',
};

const SENSITIVE_TOOLS = new Set([
  'whatsapp_message',
  'make_call',
  'send_sms',
]);

class DeviceActionEngine {
  async getTaskLogs() {
    try {
      const raw = await AsyncStorage.getItem(TASK_LOGS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  async saveTaskLog(record) {
    try {
      const logs = await this.getTaskLogs();
      const updated = [record, ...logs].slice(0, 50);
      await AsyncStorage.setItem(TASK_LOGS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }

  requiresConfirmation(toolName, confirmEnabled = true) {
    return confirmEnabled && SENSITIVE_TOOLS.has(toolName);
  }

  describeConfirmation(toolName, args = {}) {
    switch (toolName) {
      case 'whatsapp_message':
        return `WhatsApp-এ ${args.contact_name || 'contact'}-কে "${args.message || ''}" পাঠাবো?`;
      case 'make_call':
        return `${args.target || 'contact'}-কে কল করবো?`;
      case 'send_sms':
        return `${args.target || 'contact'}-কে SMS "${args.message || ''}" পাঠাবো?`;
      default:
        return `Confirm action ${toolName}?`;
    }
  }

  async executeTool(toolName, args = {}, options = {}) {
    const taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const startTime = new Date().toISOString();
    const { onProgress, onPlanUpdate, confirmed = false, existingPlan = null } = options;

    const plan = existingPlan || createExecutionPlan(toolName, args);
    const updateStep = (idx, status, detail = null) => {
      if (plan.steps[idx]) {
        plan.steps[idx].status = status;
        if (detail) plan.steps[idx].executionResult = detail;
      }
      onPlanUpdate?.({ ...plan, steps: [...plan.steps] });
    };

    const record = {
      taskId,
      action: toolName,
      args,
      status: TASK_STATES.EXECUTING,
      startTime,
      completionTime: null,
      error: null,
      verificationResult: null,
    };

    try {
      let result = null;
      updateStep(0, PLAN_STATUS.COMPLETED, 'Intent understood');

      switch (toolName) {
        case 'open_app': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          onProgress?.(`Opening ${args.app_name}...`);
          result = await NativeDeviceControl.openApp(args.app_name || '');
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
          updateStep(
            2,
            result.verifiedForeground ? PLAN_STATUS.COMPLETED : result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED,
            result.message,
          );
          break;
        }
        case 'whatsapp_message': {
          updateStep(0, PLAN_STATUS.IN_PROGRESS);
          onProgress?.(`Looking up ${args.contact_name} in contacts...`);
          let phone = '';
          try {
            const contacts = await NativeDeviceControl.searchContacts(args.contact_name || '');
            if (contacts.length > 0) phone = contacts[0].phone;
          } catch {
            // Contacts permission might be denied
          }
          updateStep(0, phone ? PLAN_STATUS.COMPLETED : PLAN_STATUS.SKIPPED, phone || 'Direct WhatsApp');
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          onProgress?.('Opening WhatsApp conversation...');
          result = await NativeDeviceControl.openWhatsAppChat(
            phone,
            args.message || '',
            confirmed,
          );
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, confirmed ? PLAN_STATUS.COMPLETED : PLAN_STATUS.WAITING_FOR_CONFIRMATION);
          updateStep(
            3,
            result.messageSent ? PLAN_STATUS.COMPLETED : confirmed ? PLAN_STATUS.FAILED : PLAN_STATUS.PENDING,
            result.message,
          );
          break;
        }
        case 'youtube_play_or_search': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          onProgress?.(`Opening YouTube for "${args.query || 'video'}"...`);
          result = await NativeDeviceControl.openYouTube(args.query || '', args.video_url || '', true);
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(
            2,
            result.playbackStarted ? PLAN_STATUS.COMPLETED : result.success ? PLAN_STATUS.FAILED : PLAN_STATUS.FAILED,
          );
          updateStep(
            3,
            result.playbackStarted ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED,
            result.message,
          );
          break;
        }
        case 'instagram_open': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          onProgress?.('Opening Instagram...');
          result = await NativeDeviceControl.openInstagram(args.username || '');
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'maps_navigate': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          onProgress?.(`Starting Google Maps navigation to ${args.destination}...`);
          result = await NativeDeviceControl.openMapsNavigation(args.destination || '');
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
          break;
        }
        case 'make_call': {
          updateStep(0, PLAN_STATUS.IN_PROGRESS);
          let phone = args.target || '';
          if (!/^[0-9+*#]+$/.test(phone.replace(/\s+/g, ''))) {
            try {
              const contacts = await NativeDeviceControl.searchContacts(phone);
              if (contacts.length > 0) phone = contacts[0].phone;
            } catch {
              // ignore
            }
          }
          updateStep(0, PLAN_STATUS.COMPLETED, phone);
          updateStep(1, confirmed ? PLAN_STATUS.COMPLETED : PLAN_STATUS.WAITING_FOR_CONFIRMATION);
          updateStep(2, PLAN_STATUS.IN_PROGRESS);
          onProgress?.(`Preparing call to ${phone}...`);
          result = await NativeDeviceControl.makePhoneCall(phone, confirmed);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
          break;
        }
        case 'send_sms': {
          updateStep(0, PLAN_STATUS.IN_PROGRESS);
          let phone = args.target || '';
          if (!/^[0-9+*#]+$/.test(phone.replace(/\s+/g, ''))) {
            try {
              const contacts = await NativeDeviceControl.searchContacts(phone);
              if (contacts.length > 0) phone = contacts[0].phone;
            } catch {
              // ignore
            }
          }
          updateStep(0, PLAN_STATUS.COMPLETED, phone);
          updateStep(1, confirmed ? PLAN_STATUS.COMPLETED : PLAN_STATUS.WAITING_FOR_CONFIRMATION);
          updateStep(2, PLAN_STATUS.IN_PROGRESS);
          onProgress?.(`Preparing SMS to ${phone}...`);
          result = await NativeDeviceControl.sendSms(phone, args.message || '', confirmed);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
          break;
        }
        case 'camera_capture': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          onProgress?.('Opening camera...');
          result = await NativeDeviceControl.openCameraCapture();
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'device_control': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          const cat = (args.category || '').toLowerCase();
          const val = (args.value || '').toLowerCase();
          if (cat === 'flashlight') {
            result = await NativeDeviceControl.setFlashlight(val === 'on' || val === 'true');
          } else if (cat === 'volume') {
            result = await NativeDeviceControl.adjustVolume(val || 'up');
          } else if (cat === 'media') {
            result = await NativeDeviceControl.mediaControl(val || 'toggle');
          } else if (cat === 'settings') {
            result = await NativeDeviceControl.openSystemSettings(val || 'general');
          } else {
            const status = await NativeDeviceControl.getDeviceStatus();
            result = {
              success: true,
              message: `Battery ${status.batteryPercent}%${status.isCharging ? ' (charging)' : ''}, ${
                status.isWifi ? 'Wi-Fi connected' : status.isOnline ? 'Online' : 'Offline'
              }, Media volume ${status.mediaVolume}/${status.maxMediaVolume}.`,
              status,
            };
          }
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'screen_understand_or_act': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          const act = (args.action || 'read').toLowerCase();
          if (act === 'read') {
            const tree = await NativeDeviceControl.getScreenContent();
            if (!tree.available) {
              result = { success: false, message: tree.reason || 'Accessibility service is disabled.' };
            } else {
              const labels = (tree.elements || [])
                .map((e) => e.text || e.description)
                .filter(Boolean)
                .slice(0, 12);
              result = {
                success: true,
                message: `Current app: ${tree.packageName}. Visible items: ${labels.join(', ') || 'none'}.`,
                screen: tree,
              };
            }
          } else if (act === 'automate') {
            const goal = args.target || 'Complete requested UI task';
            let lastReason = '';
            let completed = false;
            for (let step = 0; step < 5; step++) {
              const tree = await NativeDeviceControl.getScreenContent();
              if (!tree.available) {
                lastReason = tree.reason || 'Accessibility service is disabled.';
                break;
              }
              const decision = await GeminiService.decideNextScreenAction(goal, tree, step);
              lastReason = decision.reason || '';
              if (decision.action === 'done') {
                completed = true;
                break;
              }
              if (decision.action === 'fail') {
                completed = false;
                break;
              }
              onProgress?.(`Screen step ${step + 1}: ${decision.action} ${decision.target || ''}`);
              await NativeDeviceControl.performScreenAction(decision.action, decision.target || '');
              await new Promise((r) => setTimeout(r, 950));
            }
            result = {
              success: completed,
              message: completed
                ? `Screen automation completed: ${lastReason || goal}`
                : `Screen automation stopped: ${lastReason || 'Could not verify target screen.'}`,
            };
          } else {
            result = await NativeDeviceControl.performScreenAction(act, args.target || '');
          }
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'read_notifications': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          const data = await NativeDeviceControl.getRecentNotifications(args.app_filter || null);
          if (!data.available) {
            result = { success: false, message: data.reason };
          } else if (!data.items || data.items.length === 0) {
            result = { success: true, message: 'No recent notifications found.' };
          } else {
            const summary = data.items
              .slice(0, 5)
              .map((n) => `${n.title}: ${n.text}`)
              .join('; ');
            result = { success: true, message: `Recent notifications: ${summary}`, items: data.items };
          }
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'save_memory': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          const saved = await MemoryService.addMemory(args.content, args.category || 'Personal');
          result = {
            success: Boolean(saved),
            message: saved ? `Saved to memory: "${saved.content}"` : 'Could not save empty memory.',
          };
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        default:
          result = { success: false, message: `Unsupported tool: ${toolName}` };
      }

      record.completionTime = new Date().toISOString();
      record.status = result?.success ? TASK_STATES.COMPLETED : TASK_STATES.FAILED;
      record.verificationResult = result?.verifiedForeground
        ? 'Verified in foreground via Accessibility Service'
        : result?.message || 'Completed';
      if (!result?.success) {
        record.error = result?.message || 'Execution failed';
      }
      await this.saveTaskLog(record);

      return { ...result, taskRecord: record, plan };
    } catch (err) {
      record.completionTime = new Date().toISOString();
      record.status = TASK_STATES.FAILED;
      record.error = err.message;
      await this.saveTaskLog(record);
      return { success: false, message: err.message, taskRecord: record, plan };
    }
  }
}

export default new DeviceActionEngine();
