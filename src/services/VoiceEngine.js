import { PermissionsAndroid } from 'react-native';
import { ariaAudioEmitter, NativeBackground, NativeLiveAudio } from '../native/AriaNative';
import GeminiService, {
  ARIA_TOOL_DECLARATIONS,
  DEFAULT_LIVE_MODEL,
} from './GeminiService';
import DeviceActionEngine, { TASK_STATES } from './DeviceActionEngine';
import MemoryService from './MemoryService';
import { createExecutionPlan, PLAN_STATUS } from './TaskPlanner';

export const VOICE_STATES = {
  IDLE: 'IDLE',
  LISTENING: 'LISTENING',
  RECORDING: 'RECORDING',
  PROCESSING: 'PROCESSING',
  GENERATING_SPEECH: 'GENERATING_SPEECH',
  SPEAKING: 'SPEAKING',
  INTERRUPTED: 'INTERRUPTED',
  ERROR: 'ERROR',
};

const STT_ERROR_MESSAGES = {
  1: 'Network timeout during speech recognition.',
  2: 'Network error. Please check your internet connection.',
  3: 'Microphone audio recording error.',
  4: 'Speech recognition server error.',
  5: 'Speech recognizer cancelled.',
  6: 'No speech detected. Please speak clearly and try again.',
  7: 'Could not recognize speech. Please try again.',
  8: 'Speech recognizer is busy. Please try again.',
  9: 'Microphone permission denied.',
};

class VoiceEngine {
  constructor() {
    this.listeners = new Set();
    this.subscriptions = [];
    this.isLiveConnected = false;
    this.isListeningNative = false;
    this.voiceState = VOICE_STATES.IDLE;
    this.animationState = 'still'; // 'still' | 'thinking' | 'talking'
    this.taskState = TASK_STATES.IDLE;
    this.pendingConfirmation = null;
    this.initialized = false;
    this.sttTimeoutTimer = null;
    this.speechToken = 0;
  }

  init() {
    if (this.initialized || !ariaAudioEmitter) return;
    this.initialized = true;

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaVoiceState', ({ state }) => {
        if (state === 'talking') {
          this.setAnimState('talking');
          this.setVoiceState(VOICE_STATES.SPEAKING);
        } else if (state === 'thinking') {
          this.setAnimState('thinking');
          this.setVoiceState(VOICE_STATES.PROCESSING);
        } else if (state === 'listening') {
          this.setAnimState('still');
          this.setVoiceState(VOICE_STATES.LISTENING);
          this.setTaskState(TASK_STATES.LISTENING);
        } else {
          this.setAnimState('still');
          if (!this.isListeningNative && !this.isLiveConnected) {
            this.setVoiceState(VOICE_STATES.IDLE);
          }
          this.setTaskState(TASK_STATES.IDLE);
        }
      }),
    );

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaAudioLevel', ({ level }) => {
        this.emit({ type: 'audioLevel', level });
      }),
    );

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaLiveTranscription', ({ role, text }) => {
        if (text) {
          MemoryService.appendMessage(role || 'model', text);
          this.emit({ type: 'message', role: role || 'model', text });
        }
      }),
    );

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaLiveToolCall', async ({ callId, name, args }) => {
        let parsedArgs = {};
        try {
          parsedArgs = typeof args === 'string' ? JSON.parse(args) : args || {};
        } catch {
          parsedArgs = {};
        }
        await this.handleLiveToolCall(callId, name, parsedArgs);
      }),
    );

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaLiveError', ({ message }) => {
        this.isLiveConnected = false;
        this.setAnimState('still');
        this.setVoiceState(VOICE_STATES.ERROR);
        this.setTaskState(TASK_STATES.FAILED);
        this.emit({ type: 'error', message });
        setTimeout(() => {
          if (this.voiceState === VOICE_STATES.ERROR) {
            this.setVoiceState(VOICE_STATES.IDLE);
          }
        }, 2200);
      }),
    );

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaNativeSttSpeechDetected', () => {
        this.setVoiceState(VOICE_STATES.RECORDING);
      }),
    );

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaNativeSttPartial', ({ text }) => {
        this.emit({ type: 'partial', text });
      }),
    );

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaNativeSttResult', async ({ text }) => {
        this.clearSttTimeout();
        this.isListeningNative = false;
        if (text && text.trim()) {
          this.setVoiceState(VOICE_STATES.PROCESSING);
          await this.processTextCommand(text.trim(), { speakReply: true });
        } else {
          this.setAnimState('still');
          this.setVoiceState(VOICE_STATES.IDLE);
          this.setTaskState(TASK_STATES.IDLE);
          this.emit({ type: 'error', message: 'কোনো কথা শোনা যায়নি। আবার চেষ্টা করো।' });
        }
      }),
    );

    this.subscriptions.push(
      ariaAudioEmitter.addListener('AriaNativeSttError', ({ code }) => {
        this.clearSttTimeout();
        this.isListeningNative = false;
        this.setAnimState('still');
        this.setVoiceState(VOICE_STATES.ERROR);
        this.setTaskState(TASK_STATES.IDLE);
        const msg = STT_ERROR_MESSAGES[code] || `Speech recognition error (${code}).`;
        this.emit({ type: 'error', message: msg });
        setTimeout(() => {
          if (this.voiceState === VOICE_STATES.ERROR) {
            this.setVoiceState(VOICE_STATES.IDLE);
          }
        }, 2000);
      }),
    );
  }

  clearSttTimeout() {
    if (this.sttTimeoutTimer) {
      clearTimeout(this.sttTimeoutTimer);
      this.sttTimeoutTimer = null;
    }
  }

  subscribe(fn) {
    this.init();
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(payload) {
    for (const fn of this.listeners) {
      try {
        fn(payload);
      } catch {
        // ignore listener errors
      }
    }
  }

  setAnimState(state) {
    this.animationState = state;
    this.emit({ type: 'animState', state });
  }

  setVoiceState(state) {
    this.voiceState = state;
    this.emit({ type: 'voiceState', state });
  }

  setTaskState(state) {
    this.taskState = state;
    this.emit({ type: 'taskState', state });
  }

  async ensureMicPermission() {
    const granted = await PermissionsAndroid.check(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );
    if (granted) return true;
    const req = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      {
        title: 'ARIA Microphone Permission',
        message: 'ARIA needs microphone access to hear your voice commands.',
        buttonPositive: 'Allow',
        buttonNegative: 'Deny',
      },
    );
    return req === PermissionsAndroid.RESULTS.GRANTED;
  }

  /**
   * Speaks ONLY using the 3rd natural Gemini Neural Aoede (24kHz PCM) voice.
   * Never falls back to robotic or system Android TextToSpeech.
   */
  async speakNaturally(text) {
    const clean = (text || '').trim();
    if (!clean) {
      this.setAnimState('still');
      this.setVoiceState(VOICE_STATES.IDLE);
      return;
    }

    const token = ++this.speechToken;
    await NativeLiveAudio.stopAudioPlayback();
    if (token !== this.speechToken) return;

    this.setAnimState('thinking');
    this.setVoiceState(VOICE_STATES.GENERATING_SPEECH);

    try {
      const [settings, apiKey] = await Promise.all([
        GeminiService.getSettings(),
        GeminiService.getApiKey(),
      ]);
      const voiceName = settings.voiceName || 'Aoede';
      const b64Audio = await GeminiService.synthesizeNeuralSpeech(clean, voiceName);
      if (token !== this.speechToken) return;

      if (b64Audio) {
        this.setAnimState('talking');
        this.setVoiceState(VOICE_STATES.SPEAKING);
        await NativeLiveAudio.playBase64Pcm24k(b64Audio);
        if (token === this.speechToken) {
          this.setAnimState('still');
          this.setVoiceState(VOICE_STATES.IDLE);
        }
        return;
      }

      if (apiKey) {
        this.setAnimState('talking');
        this.setVoiceState(VOICE_STATES.SPEAKING);
        const ok = await NativeLiveAudio.speakViaGeminiLive(
          apiKey,
          DEFAULT_LIVE_MODEL,
          voiceName,
          clean,
        );
        if (token === this.speechToken) {
          this.setAnimState('still');
          this.setVoiceState(ok ? VOICE_STATES.IDLE : VOICE_STATES.ERROR);
          if (!ok) {
            this.emit({
              type: 'error',
              message: 'Natural voice (Aoede) unavailable right now. Check API key or network.',
            });
          }
        }
        return;
      }

      this.setAnimState('still');
      this.setVoiceState(VOICE_STATES.ERROR);
      this.emit({
        type: 'error',
        message: 'Natural voice (Aoede) unavailable right now. Check API key or network.',
      });
    } catch (err) {
      if (token === this.speechToken) {
        this.setAnimState('still');
        this.setVoiceState(VOICE_STATES.ERROR);
        this.emit({
          type: 'error',
          message: `Voice playback error: ${err?.message || 'Unknown error'}`,
        });
      }
    }
  }

  async toggleVoiceSession() {
    this.init();

    // Stop active playback or live/STT session cleanly
    if (this.voiceState === VOICE_STATES.SPEAKING || this.voiceState === VOICE_STATES.GENERATING_SPEECH) {
      this.speechToken++;
      await NativeLiveAudio.stopAudioPlayback();
      this.setAnimState('still');
      this.setVoiceState(VOICE_STATES.INTERRUPTED);
      setTimeout(() => {
        if (this.voiceState === VOICE_STATES.INTERRUPTED) {
          this.setVoiceState(VOICE_STATES.IDLE);
        }
      }, 300);
      return;
    }

    if (this.isLiveConnected) {
      await NativeLiveAudio.disconnectLiveSession();
      this.isLiveConnected = false;
      this.setAnimState('still');
      this.setVoiceState(VOICE_STATES.IDLE);
      this.setTaskState(TASK_STATES.IDLE);
      this.emit({ type: 'liveStatus', connected: false });
      return;
    }

    if (this.isListeningNative) {
      this.clearSttTimeout();
      await NativeLiveAudio.stopNativeSpeechRecognition();
      this.isListeningNative = false;
      this.setAnimState('still');
      this.setVoiceState(VOICE_STATES.IDLE);
      this.setTaskState(TASK_STATES.IDLE);
      return;
    }

    const hasMic = await this.ensureMicPermission();
    if (!hasMic) {
      this.setVoiceState(VOICE_STATES.ERROR);
      this.emit({
        type: 'error',
        message: 'Microphone permission denied. Enable Microphone in Permissions.',
      });
      return;
    }

    const settings = await GeminiService.getSettings();
    const apiKey = await GeminiService.getApiKey();
    const bridgeUrl = await GeminiService.getBridgeUrl();

    if (!apiKey && !bridgeUrl) {
      this.setVoiceState(VOICE_STATES.ERROR);
      this.emit({
        type: 'error',
        message: 'Please configure your Google Gemini API key in Settings first.',
      });
      return;
    }

    if (settings.voiceMode !== 'native') {
      const memories = await MemoryService.getMemories();
      const sysInstruction = GeminiService.buildSystemInstruction(
        memories,
        settings.userName,
      );
      try {
        this.setAnimState('thinking');
        this.setVoiceState(VOICE_STATES.PROCESSING);
        await NativeLiveAudio.connectLiveSession(
          apiKey,
          bridgeUrl,
          DEFAULT_LIVE_MODEL,
          settings.voiceName || 'Aoede',
          sysInstruction,
          JSON.stringify(ARIA_TOOL_DECLARATIONS),
        );
        this.isLiveConnected = true;
        this.setVoiceState(VOICE_STATES.LISTENING);
        this.emit({ type: 'liveStatus', connected: true });
        return;
      } catch (err) {
        this.isLiveConnected = false;
        this.setAnimState('still');
        this.setVoiceState(VOICE_STATES.ERROR);
        this.emit({
          type: 'error',
          message: `Gemini Live connection failed: ${err?.message || 'Check API key or internet.'}`,
        });
        return;
      }
    }

    await this.startNativeStt(settings.language || 'bn-IN');
  }

  async startNativeStt(languageTag = 'bn-IN') {
    try {
      this.speechToken++;
      await NativeLiveAudio.stopAudioPlayback();
      this.isListeningNative = true;
      this.setAnimState('still');
      this.setVoiceState(VOICE_STATES.LISTENING);
      this.setTaskState(TASK_STATES.LISTENING);

      this.clearSttTimeout();
      this.sttTimeoutTimer = setTimeout(async () => {
        if (this.isListeningNative) {
          this.isListeningNative = false;
          await NativeLiveAudio.stopNativeSpeechRecognition();
          this.setVoiceState(VOICE_STATES.IDLE);
          this.setTaskState(TASK_STATES.IDLE);
          this.emit({ type: 'error', message: 'Speech recognition timed out. Tap mic to try again.' });
        }
      }, 15000);

      await NativeLiveAudio.startNativeSpeechRecognition(languageTag);
    } catch (err) {
      this.clearSttTimeout();
      this.isListeningNative = false;
      this.setAnimState('still');
      this.setVoiceState(VOICE_STATES.ERROR);
      this.setTaskState(TASK_STATES.FAILED);
      this.emit({ type: 'error', message: err.message || 'Microphone unavailable.' });
    }
  }

  syncFloatingPanel(plan, statusLabel = 'WORKING') {
    try {
      if (plan) {
        NativeBackground.updateFloatingTasks?.(
          JSON.stringify({
            title: plan.title,
            status: statusLabel,
            steps: plan.steps,
          }),
        );
      }
    } catch {
      // ignore if background service not active
    }
  }

  async handleLiveToolCall(callId, name, args) {
    this.setAnimState('thinking');
    this.setVoiceState(VOICE_STATES.PROCESSING);
    this.setTaskState(TASK_STATES.PLANNING);
    const settings = await GeminiService.getSettings();
    const plan = createExecutionPlan(name, args);
    this.emit({ type: 'plan', plan });
    this.syncFloatingPanel(plan, 'WORKING');

    if (DeviceActionEngine.requiresConfirmation(name, settings.confirmSensitiveActions)) {
      const prompt = DeviceActionEngine.describeConfirmation(name, args);
      if (plan.steps[2]) plan.steps[2].status = PLAN_STATUS.WAITING_FOR_CONFIRMATION;
      this.emit({ type: 'plan', plan });
      this.syncFloatingPanel(plan, 'CONFIRM');
      this.pendingConfirmation = { mode: 'live', callId, name, args, prompt, plan };
      this.setTaskState(TASK_STATES.WAITING_FOR_CONFIRMATION);
      this.emit({ type: 'confirmation', prompt, name, args });
      return;
    }

    this.setTaskState(TASK_STATES.EXECUTING);
    const res = await DeviceActionEngine.executeTool(name, args, {
      existingPlan: plan,
      onPlanUpdate: (p) => {
        this.emit({ type: 'plan', plan: p });
        this.syncFloatingPanel(p, 'WORKING');
      },
      onProgress: (msg) => this.emit({ type: 'progress', text: msg }),
    });
    this.syncFloatingPanel(res.plan || plan, res.success ? 'COMPLETED' : 'FAILED');
    this.setTaskState(res.success ? TASK_STATES.COMPLETED : TASK_STATES.FAILED);
    await NativeLiveAudio.sendToolResponse(callId, name, res);
  }

  async resolveConfirmation(approved) {
    const pending = this.pendingConfirmation;
    this.pendingConfirmation = null;
    this.emit({ type: 'confirmationCleared' });

    if (!pending) return;

    if (!approved) {
      const cancelMsg = 'ঠিক আছে, কাজটি বাতিল করা হয়েছে।';
      this.setTaskState(TASK_STATES.IDLE);
      this.syncFloatingPanel(pending.plan, 'CANCELLED');
      if (pending.mode === 'live') {
        await NativeLiveAudio.sendToolResponse(pending.callId, pending.name, {
          success: false,
          cancelled: true,
          message: cancelMsg,
        });
      } else {
        await MemoryService.appendMessage('model', cancelMsg);
        this.emit({ type: 'message', role: 'model', text: cancelMsg });
        await this.speakNaturally(cancelMsg);
      }
      return;
    }

    this.setAnimState('thinking');
    this.setVoiceState(VOICE_STATES.PROCESSING);
    this.setTaskState(TASK_STATES.EXECUTING);
    const res = await DeviceActionEngine.executeTool(pending.name, pending.args, {
      confirmed: true,
      existingPlan: pending.plan,
      onPlanUpdate: (p) => {
        this.emit({ type: 'plan', plan: p });
        this.syncFloatingPanel(p, 'WORKING');
      },
      onProgress: (msg) => this.emit({ type: 'progress', text: msg }),
    });
    this.syncFloatingPanel(res.plan || pending.plan, res.success ? 'COMPLETED' : 'FAILED');
    this.setTaskState(res.success ? TASK_STATES.COMPLETED : TASK_STATES.FAILED);

    if (pending.mode === 'live') {
      await NativeLiveAudio.sendToolResponse(pending.callId, pending.name, res);
    } else {
      const reply = res.message || 'কাজটি সম্পন্ন হয়েছে।';
      await MemoryService.appendMessage('model', reply);
      this.emit({ type: 'message', role: 'model', text: reply });
      await this.speakNaturally(reply);
    }
  }

  async processTextCommand(text, { speakReply = true } = {}) {
    this.init();
    const clean = (text || '').trim();
    if (!clean) return;

    await MemoryService.appendMessage('user', clean);
    this.emit({ type: 'message', role: 'user', text: clean });
    this.setAnimState('thinking');
    this.setVoiceState(VOICE_STATES.PROCESSING);
    this.setTaskState(TASK_STATES.UNDERSTANDING);

    try {
      const [history, memories, settings] = await Promise.all([
        MemoryService.getConversationHistory(),
        MemoryService.getMemories(),
        GeminiService.getSettings(),
      ]);

      this.setTaskState(TASK_STATES.PLANNING);
      const { textReply, toolCalls } = await GeminiService.generateWithTools(
        clean,
        history,
        memories,
      );

      let finalMessage = textReply;

      if (toolCalls.length > 0) {
        const firstCall = toolCalls[0];
        const toolName = firstCall.name;
        const toolArgs = firstCall.args || {};
        const plan = createExecutionPlan(toolName, toolArgs);
        this.emit({ type: 'plan', plan });
        this.syncFloatingPanel(plan, 'WORKING');

        if (DeviceActionEngine.requiresConfirmation(toolName, settings.confirmSensitiveActions)) {
          const prompt = DeviceActionEngine.describeConfirmation(toolName, toolArgs);
          this.pendingConfirmation = {
            mode: 'text',
            name: toolName,
            args: toolArgs,
            prompt,
            plan,
          };
          this.setTaskState(TASK_STATES.WAITING_FOR_CONFIRMATION);
          this.emit({ type: 'confirmation', prompt, name: toolName, args: toolArgs });
          await MemoryService.appendMessage('model', prompt);
          this.emit({ type: 'message', role: 'model', text: prompt });
          if (speakReply) await this.speakNaturally(prompt);
          return;
        }

        const results = [];
        for (const call of toolCalls) {
          this.setTaskState(TASK_STATES.EXECUTING);
          const execRes = await DeviceActionEngine.executeTool(call.name, call.args || {}, {
            existingPlan: plan,
            onPlanUpdate: (p) => {
              this.emit({ type: 'plan', plan: p });
              this.syncFloatingPanel(p, 'WORKING');
            },
            onProgress: (msg) => {
              this.emit({ type: 'progress', text: msg });
            },
          });
          results.push(execRes);
        }

        const allOk = results.every((r) => r.success);
        this.syncFloatingPanel(plan, allOk ? 'COMPLETED' : 'FAILED');
        this.setTaskState(allOk ? TASK_STATES.COMPLETED : TASK_STATES.FAILED);
        finalMessage =
          results.map((r) => r.message).filter(Boolean).join(' ') ||
          textReply ||
          'কাজটি সম্পন্ন হয়েছে।';
      } else {
        this.setTaskState(TASK_STATES.COMPLETED);
      }

      if (!finalMessage) {
        finalMessage = 'আমি সাহায্য করার জন্য প্রস্তুত।';
      }

      await MemoryService.appendMessage('model', finalMessage);
      this.emit({ type: 'message', role: 'model', text: finalMessage });

      if (speakReply) {
        await this.speakNaturally(finalMessage);
      } else {
        this.setAnimState('still');
        this.setVoiceState(VOICE_STATES.IDLE);
      }
    } catch (err) {
      const errMsg = err.message || 'অনুরোধটি প্রসেস করা যায়নি।';
      this.setAnimState('still');
      this.setVoiceState(VOICE_STATES.ERROR);
      this.setTaskState(TASK_STATES.FAILED);
      await MemoryService.appendMessage('model', errMsg);
      this.emit({ type: 'error', message: errMsg });
      if (speakReply) {
        await this.speakNaturally(errMsg);
      }
    }
  }
}

export default new VoiceEngine();
