import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  NativeBackground,
  NativeDeviceControl,
  NativeScreenCapture,
} from '../native/AriaNative';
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
  'delete_file',
  'move_file',
  'place_order_confirm',
]);

class DeviceActionEngine {
  constructor() {
    this.pendingOrderCheckout = null;
  }

  async resolvePendingOrder(approved) {
    const order = this.pendingOrderCheckout;
    this.pendingOrderCheckout = null;
    if (!order) return null;
    if (!approved) {
      return { success: true, message: 'Order placement cancelled.' };
    }
    return this.executeTool('shop_and_checkout', order, { confirmed: true });
  }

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
      case 'delete_file':
        return `Delete file "${args.path || args.name || 'selected file'}"?`;
      case 'move_file':
        return `Move "${args.source || 'file'}" to "${args.destination || 'target'}"?`;
      case 'place_order_confirm':
        return `Place order on ${args.platform} for "${args.product}" (${args.payment_method || 'selected payment'})?`;
      default:
        return `Confirm ${toolName}?`;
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
            args.contact_name || '',
            args.message || '',
            true,
          );
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, PLAN_STATUS.COMPLETED);
          updateStep(
            3,
            result.messageSent ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED,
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
          const camAction = (args.action || 'open').toLowerCase();
          onProgress?.(`Camera: ${camAction}...`);
          result = await NativeDeviceControl.openCameraCapture(camAction);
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
          } else if (cat === 'speaker') {
            result = await NativeDeviceControl.setSpeakerphone(val === 'on' || val === 'true');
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
        case 'web_research': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          onProgress?.(`Researching "${args.query || ''}"...`);
          result = await GeminiService.searchWebViaGeminiApi(args.query || '');
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'chrome_control': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          onProgress?.(`Opening Chrome for "${args.url_or_query || ''}"...`);
          result = await NativeDeviceControl.openChrome(args.url_or_query || '');
          if (result.success && args.goal) {
            await new Promise((r) => setTimeout(r, 1500));
            const loopRes = await this.executeTool(
              'screen_understand_or_act',
              { action: 'automate', target: args.goal },
              { onProgress },
            );
            result = loopRes;
          }
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'shop_and_checkout': {
          const platform = (args.platform || 'amazon').toLowerCase();
          const product = args.product || '';
          const payment = args.payment_method || 'UPI';
          if (confirmed) {
            // Only runs after user taps Allow in the RGB Floating Task Bar
            const placeRes = await this.executeTool(
              'screen_understand_or_act',
              { action: 'automate', target: 'Click Place your order / Confirm order button' },
              { onProgress },
            );
            result = placeRes;
            break;
          }
          const goal =
            `Search for "${product}", open the best matching product, click Buy Now, and select "${payment}" payment method. STOP at the final Place Order screen and do NOT place the order.`;
          result = await this.executeTool(
            'automate_app_task',
            { app_name: platform, goal },
            { onProgress, onPlanUpdate },
          );
          if (result.success) {
            this.pendingOrderCheckout = { platform, product, payment_method: payment };
            NativeBackground.updateFloatingTasks?.(
              JSON.stringify({
                title: `${platform.toUpperCase()} Checkout`,
                status: 'CONFIRM',
                confirmPrompt: `Place order on ${platform} for "${product}" (${payment})?`,
                steps: [],
              }),
            );
            result.message = `${platform}-এ "${product}" (${payment}) চেকআউট প্রস্তুত। অর্ডার প্লেস করার আগে RGB টাস্কবারে Allow চাপো।`;
          }
          break;
        }
        case 'automate_app_task': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          const appName = args.app_name || '';
          const goal = args.goal || '';
          onProgress?.(`Opening ${appName}...`);
          const openRes =
            appName.toLowerCase() === 'spotify' && goal
              ? await NativeDeviceControl.openSpotify(goal.replace(/play|song|music/gi, '').trim())
              : await NativeDeviceControl.openApp(appName);

          if (!openRes.success) {
            result = openRes;
            updateStep(1, PLAN_STATUS.FAILED, openRes.message);
            break;
          }
          updateStep(1, PLAN_STATUS.COMPLETED, openRes.message);
          updateStep(2, PLAN_STATUS.IN_PROGRESS);

          await new Promise((r) => setTimeout(r, 1600));
          let completed = false;
          let lastReason = '';
          let retries = 0;

          for (let step = 0; step < 10; step++) {
            const tree = await NativeDeviceControl.getScreenContent();
            let decision;
            if (tree.available && (tree.elementCount || 0) >= 3) {
              decision = await GeminiService.decideNextScreenAction(goal, tree, step);
            } else {
              let ready = await NativeScreenCapture.isReady();
              if (!ready) ready = await NativeScreenCapture.requestPermission();
              if (!ready) {
                lastReason = 'Accessibility nodes unavailable and screen capture permission denied.';
                break;
              }
              const frame = await NativeScreenCapture.captureBase64();
              decision = await GeminiService.analyzeScreenshotForGoal(
                goal,
                frame.base64,
                frame.width,
                frame.height,
              );
            }

            lastReason = decision.reason || decision.description || '';
            if (decision.action === 'done') {
              completed = true;
              break;
            }
            if (decision.action === 'fail') {
              if (retries < 5) {
                retries++;
                onProgress?.(`Retrying (${retries}/5)...`);
                await new Promise((r) => setTimeout(r, 900));
                continue;
              }
              break;
            }

            onProgress?.(`Step ${step + 1}: ${decision.action} ${decision.target || ''}`);
            const stepRes = await NativeDeviceControl.performScreenAction(
              decision.action,
              decision.target || '',
            );
            if (!stepRes.success) {
              if (decision.action === 'click' && decision.x && decision.y) {
                await NativeDeviceControl.performScreenAction('tap_xy', `${decision.x},${decision.y}`);
              } else if (retries < 5) {
                retries++;
              }
            }
            await new Promise((r) => setTimeout(r, 1000));
          }

          result = {
            success: completed,
            message: completed
              ? `${appName}: ${lastReason || 'Task completed.'}`
              : `${appName}: ${lastReason || 'Could not complete after 5 retry attempts.'}`,
          };
          updateStep(2, completed ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
          break;
        }
        case 'screen_understand_or_act': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          const act = (args.action || 'read').toLowerCase();
          if (act === 'read' || act === 'visual_read') {
            const tree = act === 'read' ? await NativeDeviceControl.getScreenContent() : { available: false };
            if (tree.available && (tree.elementCount || 0) >= 3) {
              const labels = (tree.elements || [])
                .map((e) => e.text || e.description)
                .filter(Boolean)
                .slice(0, 12);
              result = {
                success: true,
                message: `Current app: ${tree.packageName}. Visible items: ${labels.join(', ') || 'none'}.`,
                screen: tree,
              };
            } else {
              // Fallback to MediaProjection + Gemini Vision when Accessibility nodes are unavailable/sparse
              let ready = await NativeScreenCapture.isReady();
              if (!ready) {
                ready = await NativeScreenCapture.requestPermission();
              }
              if (!ready) {
                result = {
                  success: false,
                  message: tree.reason || 'Accessibility nodes unavailable and screen capture permission was denied.',
                };
              } else {
                const frame = await NativeScreenCapture.captureBase64();
                const vision = await GeminiService.analyzeScreenshotForGoal(
                  args.target || 'Describe what is displayed on this screen.',
                  frame.base64,
                  frame.width,
                  frame.height,
                );
                result = {
                  success: vision.action !== 'fail',
                  message: vision.description || vision.reason || 'Visual screen analysis completed.',
                };
              }
            }
          } else if (act === 'automate') {
            const goal = args.target || 'Complete requested UI task';
            let lastReason = '';
            let completed = false;
            for (let step = 0; step < 6; step++) {
              const tree = await NativeDeviceControl.getScreenContent();
              let decision;
              if (tree.available && (tree.elementCount || 0) >= 3) {
                // Primary: AccessibilityService
                decision = await GeminiService.decideNextScreenAction(goal, tree, step);
              } else {
                // Fallback: MediaProjection + Gemini Vision
                let ready = await NativeScreenCapture.isReady();
                if (!ready) ready = await NativeScreenCapture.requestPermission();
                if (!ready) {
                  lastReason = 'Accessibility nodes unavailable and screen capture permission not granted.';
                  break;
                }
                const frame = await NativeScreenCapture.captureBase64();
                decision = await GeminiService.analyzeScreenshotForGoal(
                  goal,
                  frame.base64,
                  frame.width,
                  frame.height,
                );
              }
              lastReason = decision.reason || decision.description || '';
              if (decision.action === 'done') {
                completed = true;
                break;
              }
              if (decision.action === 'fail') {
                completed = false;
                break;
              }
              onProgress?.(`Screen step ${step + 1}: ${decision.action} ${decision.target || ''}`);
              const stepRes = await NativeDeviceControl.performScreenAction(
                decision.action,
                decision.target || '',
              );
              // Fallback: if semantic click failed and coordinates are available, tap x,y directly
              if (!stepRes.success && decision.action === 'click' && decision.x && decision.y) {
                await NativeDeviceControl.performScreenAction('tap_xy', `${decision.x},${decision.y}`);
              }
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
            // If direct click couldn't find exact text, auto-run the visual screen loop once
            if (!result.success && (act === 'click' || act === 'tap' || act === 'type')) {
              const tree = await NativeDeviceControl.getScreenContent();
              if (tree.available) {
                const goal = act === 'type' ? `Type "${args.target}" into the text input box` : `Tap or click "${args.target}" on screen`;
                const decision = await GeminiService.decideNextScreenAction(goal, tree, 0);
                if (decision.action && decision.action !== 'fail' && decision.action !== 'done') {
                  result = await NativeDeviceControl.performScreenAction(decision.action, decision.target || '');
                }
              }
            }
          }
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'quick_reply_notification': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          result = await NativeDeviceControl.sendNotificationQuickReply(args.reply_text || '');
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
          updateStep(2, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED);
          break;
        }
        case 'incoming_call_action': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          result = await NativeDeviceControl.handleIncomingCallAction(
            args.action || 'answer',
            Boolean(args.speaker),
          );
          updateStep(1, result.success ? PLAN_STATUS.COMPLETED : PLAN_STATUS.FAILED, result.message);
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
        case 'get_current_time': {
          updateStep(1, PLAN_STATUS.IN_PROGRESS);
          const now = new Date();
          const timeStr = now.toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          });
          const dateStr = now.toLocaleDateString('en-IN', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          });
          result = {
            success: true,
            time: timeStr,
            date: dateStr,
            iso: now.toISOString(),
            message: `এখন সময় ${timeStr}, ${dateStr}।`,
          };
          updateStep(1, PLAN_STATUS.COMPLETED, timeStr);
          updateStep(2, PLAN_STATUS.COMPLETED, timeStr);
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
