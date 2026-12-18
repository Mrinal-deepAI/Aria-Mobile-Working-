import AsyncStorage from '@react-native-async-storage/async-storage';
import { SecureVault } from '../native/AriaNative';

const API_KEY_STORAGE = 'aria_gemini_api_key';
const BRIDGE_URL_STORAGE = 'aria_live_bridge_url';
const USAGE_STORAGE = 'aria_gemini_usage_v1';
const SETTINGS_STORAGE = 'aria_app_settings_v1';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_LIVE_MODEL = 'gemini-3.1-flash-live-preview';
export const DEFAULT_TTS_MODEL = 'gemini-2.5-flash-preview-tts';

export const ARIA_TOOL_DECLARATIONS = [
  {
    name: 'open_app',
    description:
      'Open an installed Android application by name or package (e.g., WhatsApp, YouTube, Instagram, Google Maps, Chrome, Settings).',
    parameters: {
      type: 'OBJECT',
      properties: {
        app_name: { type: 'STRING', description: 'Application name to open' },
      },
      required: ['app_name'],
    },
  },
  {
    name: 'whatsapp_message',
    description:
      'Prepare or send a WhatsApp message to a contact. Requires user confirmation before sending.',
    parameters: {
      type: 'OBJECT',
      properties: {
        contact_name: { type: 'STRING', description: 'Contact name' },
        message: { type: 'STRING', description: 'Message text to send' },
      },
      required: ['contact_name'],
    },
  },
  {
    name: 'web_research',
    description:
      'Search the live web using the backend Google Search API for any general question, latest news, weather, facts, or quick research WITHOUT opening Chrome or YouTube.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Search query or question to research' },
      },
      required: ['query'],
    },
  },
  {
    name: 'chrome_control',
    description:
      'Open Google Chrome to search or visit a website, and optionally perform multi-step actions inside Chrome (read page, click links, scroll, fill inputs).',
    parameters: {
      type: 'OBJECT',
      properties: {
        url_or_query: { type: 'STRING', description: 'Website URL or Google search query' },
        goal: { type: 'STRING', description: 'Optional multi-step UI goal to execute inside Chrome after opening' },
      },
      required: ['url_or_query'],
    },
  },
  {
    name: 'shop_and_checkout',
    description:
      'Open Amazon, Flipkart, or Meesho, search for a product, click Buy Now, and select the requested payment method. Stops before placing the final order to ask user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        platform: { type: 'STRING', description: 'One of: amazon, flipkart, meesho' },
        product: { type: 'STRING', description: 'Product name to search and buy' },
        payment_method: { type: 'STRING', description: 'Payment method (e.g. UPI, Cash on Delivery, Card)' },
      },
      required: ['platform', 'product'],
    },
  },
  {
    name: 'youtube_play_or_search',
    description: 'ONLY use when the user explicitly asks to open YouTube or play a song/video on YouTube.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Search query or song name' },
        video_url: { type: 'STRING', description: 'Optional direct YouTube URL' },
      },
      required: ['query'],
    },
  },
  {
    name: 'instagram_open',
    description: 'Open Instagram or navigate to a specific Instagram username.',
    parameters: {
      type: 'OBJECT',
      properties: {
        username: { type: 'STRING', description: 'Optional Instagram username' },
      },
    },
  },
  {
    name: 'maps_navigate',
    description: 'Start Google Maps navigation to a destination.',
    parameters: {
      type: 'OBJECT',
      properties: {
        destination: { type: 'STRING', description: 'Destination place or address' },
      },
      required: ['destination'],
    },
  },
  {
    name: 'make_call',
    description: 'Call a contact or phone number (requires confirmation before direct call).',
    parameters: {
      type: 'OBJECT',
      properties: {
        target: { type: 'STRING', description: 'Contact name or phone number' },
      },
      required: ['target'],
    },
  },
  {
    name: 'send_sms',
    description: 'Send an SMS to a contact or phone number (requires confirmation).',
    parameters: {
      type: 'OBJECT',
      properties: {
        target: { type: 'STRING', description: 'Contact name or phone number' },
        message: { type: 'STRING', description: 'SMS body' },
      },
      required: ['target', 'message'],
    },
  },
  {
    name: 'camera_capture',
    description: 'Open Android camera, take/capture a photo, flip/switch front and rear camera, or record a video.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          description: 'One of: open, capture, flip, video',
        },
      },
    },
  },
  {
    name: 'automate_app_task',
    description:
      'Open any installed Android app (Instagram, Facebook, ChatGPT, Spotify, gCMOB, Voice Recorder, etc.) and perform a multi-step UI goal inside it (search people, view/like/comment/repost stories, create posts, type prompts, play songs, open camera feeds).',
    parameters: {
      type: 'OBJECT',
      properties: {
        app_name: { type: 'STRING', description: 'Target application name (e.g. Instagram, Facebook, ChatGPT, Spotify, gCMOB, Recorder)' },
        goal: { type: 'STRING', description: 'Detailed goal to execute inside the app after opening it' },
      },
      required: ['app_name', 'goal'],
    },
  },
  {
    name: 'device_control',
    description:
      'Control device functions: flashlight (on/off), speaker (on/off), volume (up/down/mute), media (play/pause/next/previous), or open settings (wifi/bluetooth/display/notifications/accessibility/general), or check status.',
    parameters: {
      type: 'OBJECT',
      properties: {
        category: {
          type: 'STRING',
          description: 'One of: flashlight, speaker, volume, media, settings, status',
        },
        value: {
          type: 'STRING',
          description: 'e.g., on, off, up, down, play, pause, next, wifi, bluetooth',
        },
      },
      required: ['category'],
    },
  },
  {
    name: 'screen_understand_or_act',
    description:
      'Read current screen content via Accessibility Service, perform a single UI action (click, scroll, type, back, home), or run a multi-step visual screen automation goal (action="automate", target="<goal>").',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          description: 'One of: read, click, scroll, type, back, home, recents, automate',
        },
        target: {
          type: 'STRING',
          description: 'Text to click, direction to scroll (up/down), text to type, or multi-step goal for automate',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'quick_reply_notification',
    description:
      'Instantly reply to the latest WhatsApp or SMS notification from the notification shade without opening the app.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reply_text: { type: 'STRING', description: 'Reply message text' },
      },
      required: ['reply_text'],
    },
  },
  {
    name: 'incoming_call_action',
    description:
      'Answer or reject an incoming phone call, and optionally put the answered call on speakerphone.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: 'One of: answer, reject' },
        speaker: { type: 'BOOLEAN', description: 'Set true ONLY if user asks for speakerphone' },
      },
      required: ['action'],
    },
  },
  {
    name: 'read_notifications',
    description: 'Read recent notifications (e.g., WhatsApp or SMS messages) if Notification Access is enabled.',
    parameters: {
      type: 'OBJECT',
      properties: {
        app_filter: { type: 'STRING', description: 'Optional app filter like whatsapp' },
      },
    },
  },
  {
    name: 'get_current_time',
    description:
      "Gets the exact current local time, date, and day from the device's inbuilt system clock. ALWAYS call this when the user asks what time, date, or day it is.",
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'save_memory',
    description: 'Save a user-approved personal fact or preference into ARIA Memory.',
    parameters: {
      type: 'OBJECT',
      properties: {
        content: { type: 'STRING', description: 'Memory content to store' },
        category: { type: 'STRING', description: 'Category such as Personal, Preference, Work' },
      },
      required: ['content'],
    },
  },
];

class GeminiService {
  async getApiKey() {
    return (await SecureVault.getItem(API_KEY_STORAGE)) || '';
  }

  async setApiKey(key) {
    return SecureVault.setItem(API_KEY_STORAGE, (key || '').trim());
  }

  async getBridgeUrl() {
    return (await SecureVault.getItem(BRIDGE_URL_STORAGE)) || '';
  }

  async setBridgeUrl(url) {
    return SecureVault.setItem(BRIDGE_URL_STORAGE, (url || '').trim());
  }

  async getSettings() {
    try {
      const raw = await AsyncStorage.getItem(SETTINGS_STORAGE);
      if (!raw) {
        return {
          userName: 'Mrinal',
          voiceMode: 'live', // 'live' | 'native'
          voiceName: 'Aoede',
          language: 'bn-IN',
          backgroundModeEnabled: true,
          edgeLightingEnabled: true,
          edgeLightingIntensity: 1.0,
          confirmSensitiveActions: true,
          smsInformationEnabled: true,
          geminiModel: DEFAULT_GEMINI_MODEL,
        };
      }
      const parsed = JSON.parse(raw);
      if (!parsed.geminiModel || parsed.geminiModel === 'gemini-2.5-flash') {
        parsed.geminiModel = DEFAULT_GEMINI_MODEL;
      }
      return parsed;
    } catch {
      return {
        userName: 'Mrinal',
        voiceMode: 'live',
        voiceName: 'Aoede',
        language: 'en-IN',
        backgroundModeEnabled: false,
        edgeLightingEnabled: true,
        edgeLightingIntensity: 1.0,
        confirmSensitiveActions: true,
        geminiModel: DEFAULT_GEMINI_MODEL,
      };
    }
  }

  async saveSettings(partial) {
    const current = await this.getSettings();
    const updated = { ...current, ...partial };
    await AsyncStorage.setItem(SETTINGS_STORAGE, JSON.stringify(updated));
    return updated;
  }

  async getUsageStats() {
    try {
      const raw = await AsyncStorage.getItem(USAGE_STORAGE);
      return raw
        ? JSON.parse(raw)
        : { requests: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, lastError: null };
    } catch {
      return { requests: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, lastError: null };
    }
  }

  async recordUsage(usageMetadata, errorMsg = null) {
    const stats = await this.getUsageStats();
    const next = {
      requests: stats.requests + 1,
      promptTokens: stats.promptTokens + (usageMetadata?.promptTokenCount || 0),
      outputTokens: stats.outputTokens + (usageMetadata?.candidatesTokenCount || 0),
      totalTokens: stats.totalTokens + (usageMetadata?.totalTokenCount || 0),
      lastError: errorMsg,
      lastUpdated: new Date().toISOString(),
    };
    await AsyncStorage.setItem(USAGE_STORAGE, JSON.stringify(next));
    return next;
  }

  buildSystemInstruction(memories = [], userName = 'Mrinal') {
    const memoryBlock =
      memories.length > 0
        ? `\nUser-approved memories:\n${memories.map((m) => `- ${m.content}`).join('\n')}`
        : '';

    const nowStr = new Date().toLocaleString('en-IN', {
      dateStyle: 'full',
      timeStyle: 'medium',
    });

    return (
      `You are ARIA (Advanced Responsive Intelligent Assistant), ${userName}'s warm, natural, human-like Android personal AI assistant.\n` +
      `Current Device Clock: ${nowStr}.\n` +
      `Rules:\n` +
      `1. Language matching: If the user speaks or writes in Bengali, reply naturally in fluent, conversational Bengali (e.g., "ঠিক আছে, তোমার জন্য গানটি খুঁজছি।"). If Hindi, reply in Hindi. If English, reply in English.\n` +
      `2. Tool routing rules:\n` +
      `   - For ANY general question, latest news, weather, or quick research: ALWAYS call web_research (do NOT open Chrome or YouTube).\n` +
      `   - For opening a website or searching in a browser: call chrome_control (NEVER open YouTube for web/news searches).\n` +
      `   - ONLY call youtube_play_or_search when the user explicitly mentions YouTube or asks to play a song/video.\n` +
      `   - For Amazon, Flipkart, or Meesho shopping: call shop_and_checkout (always stop before placing order for user confirmation).\n` +
      `   - For time/date/day: call get_current_time.\n` +
      `3. NEVER claim an action succeeded unless the tool response confirms it.\n` +
      `4. Keep spoken responses natural, concise, warm, and human-like—never robotic.${memoryBlock}`
    );
  }

  async synthesizeNeuralSpeech(text, voiceName = 'Aoede') {
    const clean = (text || '').trim();
    if (!clean) return null;
    const key = await this.getApiKey();
    if (!key) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_TTS_MODEL}:generateContent?key=${encodeURIComponent(
        key,
      )}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: clean }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: voiceName || 'Aoede' },
              },
            },
          },
        }),
      });
      if (!res.ok) return null;
      const json = await res.json();
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const audioPart = parts.find((p) => p?.inlineData?.data);
      return audioPart?.inlineData?.data || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async verifyApiKey(testKey) {
    const key = (testKey || (await this.getApiKey())).trim();
    if (!key) {
      return { ok: false, error: 'API key is empty.' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
        key,
      )}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
          generationConfig: { maxOutputTokens: 10 },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json?.error?.message || `HTTP ${res.status}`;
        await this.recordUsage(null, msg);
        return { ok: false, error: msg };
      }
      await this.recordUsage(json.usageMetadata, null);
      return { ok: true, model: DEFAULT_GEMINI_MODEL };
    } catch (err) {
      const msg = err.name === 'AbortError' ? 'Verification timed out (12s).' : err.message;
      await this.recordUsage(null, msg);
      return { ok: false, error: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  async generateWithTools(userText, history = [], memories = []) {
    const key = await this.getApiKey();
    if (!key) {
      throw new Error('Google Gemini API key is not configured.');
    }
    const settings = await this.getSettings();
    const model = settings.geminiModel || DEFAULT_GEMINI_MODEL;

    const contents = [];
    for (const msg of history.slice(-10)) {
      if (!msg?.text) continue;
      contents.push({
        role: msg.role === 'user' ? 'user' : 'model',
        parts: [{ text: msg.text }],
      });
    }
    contents.push({ role: 'user', parts: [{ text: userText }] });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        key,
      )}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: this.buildSystemInstruction(memories, settings.userName) }],
          },
          contents,
          tools: [{ functionDeclarations: ARIA_TOOL_DECLARATIONS }],
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json?.error?.message || `Gemini API error (${res.status})`;
        await this.recordUsage(null, msg);
        throw new Error(msg);
      }

      await this.recordUsage(json.usageMetadata, null);
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const toolCalls = parts.filter((p) => p.functionCall).map((p) => p.functionCall);
      const textReply = parts
        .filter((p) => p.text)
        .map((p) => p.text)
        .join('\n')
        .trim();

      return { textReply, toolCalls, usageMetadata: json.usageMetadata };
    } finally {
      clearTimeout(timer);
    }
  }

  async decideNextScreenAction(goal, screenState, stepIndex = 0) {
    const key = await this.getApiKey();
    if (!key) return { action: 'fail', reason: 'API key missing.' };
    const settings = await this.getSettings();
    const model = settings.geminiModel || DEFAULT_GEMINI_MODEL;

    const elementsSummary = (screenState?.elements || [])
      .slice(0, 45)
      .map((e) => ({
        text: e.text || '',
        desc: e.description || '',
        id: e.viewId || '',
        clickable: e.clickable,
        editable: e.editable,
        x: e.centerX,
        y: e.centerY,
      }));

    const prompt =
      `Goal: ${goal}\n` +
      `Step: ${stepIndex + 1}\n` +
      `Current App Package: ${screenState?.packageName || 'unknown'}\n` +
      `Visible UI Elements (with x,y center coordinates):\n${JSON.stringify(elementsSummary)}\n\n` +
      `Rules:\n` +
      `- To tap/click an element, prefer action "tap_xy" with target "x,y" using its exact x,y coordinates (or "click" with exact text).\n` +
      `- To type any language text (Bengali/Hindi/English) into an input box, first tap the editable element if not focused, then use action "type" with target="<text>".\n` +
      `Respond ONLY with valid JSON: {"action":"tap_xy|click|type|scroll|back|done|fail","target":"x,y or exact text or direction or text to type","reason":"short reason"}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        key,
      )}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      });
      const json = await res.json();
      const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      return JSON.parse(raw);
    } catch (e) {
      return { action: 'fail', reason: e.message };
    } finally {
      clearTimeout(timer);
    }
  }

  async analyzeScreenshotForGoal(goal, base64Jpeg, width, height) {
    const key = await this.getApiKey();
    if (!key) return { action: 'fail', reason: 'API key missing.' };
    const settings = await this.getSettings();
    const model = settings.geminiModel || DEFAULT_GEMINI_MODEL;

    const prompt =
      `You are analyzing an Android phone screenshot (screen size ${width}x${height} pixels).\n` +
      `Goal: ${goal}\n` +
      `If the goal is to describe/read the screen, set action="done" and put a clear summary in "description".\n` +
      `If the goal requires tapping an element, set action="tap_xy" and target="x,y" in full ${width}x${height} screen coordinates.\n` +
      `Respond ONLY with valid JSON: {"action":"tap_xy|type|scroll|done|fail","target":"x,y or text","description":"summary","reason":"short reason"}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        key,
      )}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                { inlineData: { mimeType: 'image/jpeg', data: base64Jpeg } },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      });
      const json = await res.json();
      const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      return JSON.parse(raw);
    } catch (e) {
      return { action: 'fail', reason: e.message };
    } finally {
      clearTimeout(timer);
    }
  }

  async searchWebViaGeminiApi(query) {
    const key = await this.getApiKey();
    if (!key) return { success: false, message: 'API key missing.' };
    const settings = await this.getSettings();
    const model = settings.geminiModel || DEFAULT_GEMINI_MODEL;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        key,
      )}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Answer concisely and accurately in the user's language using live Google Search: ${query}`,
                },
              ],
            },
          ],
          tools: [{ google_search: {} }],
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        return { success: false, message: json?.error?.message || 'Web research failed.' };
      }
      await this.recordUsage(json.usageMetadata, null);
      const text = (json?.candidates?.[0]?.content?.parts || [])
        .filter((p) => p.text)
        .map((p) => p.text)
        .join('\n')
        .trim();
      return {
        success: Boolean(text),
        message: text || 'No live results found.',
      };
    } catch (e) {
      return { success: false, message: e.message };
    } finally {
      clearTimeout(timer);
    }
  }
}

export default new GeminiService();
