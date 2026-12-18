# Aria AI Voice Architecture & Reuse Guide

This document explains how the real-time AI voice system works in the Aria Frontend using the **Google Gemini Live API** (`@google/genai`), and how you can reuse this exact voice pipeline in another project.

---

## 1. End-to-End Architecture

Instead of calling Google's Gemini API directly from the browser (which would expose your `GEMINI_API_KEY`), the frontend streams raw microphone audio to a local Node.js WebSocket bridge (`/live` in `server.ts`), which maintains a live bidirectional session with Google's Gemini Multimodal Live API.

```
[Browser Mic (16kHz PCM)]
        │  WebSocket /live  ({ audio: base64 })
        ▼
[Node.js server.ts (ws)]
        │  @google/genai  ai.live.connect()
        ▼
[Google Gemini Live API (gemini-3.1-flash-live-preview, voice: Aoede)]
        │  24kHz Raw PCM Audio + Transcriptions + Tool Calls
        ▼
[Node.js server.ts (ws)]
        │  WebSocket /live  ({ type: "audio", audio: base64 })
        ▼
[Browser Web Audio API (24kHz Gapless Scheduler + AnalyserNode)]
```

---

## 2. How Each Layer Works

### A. Browser Audio Capture (`src/lib/audio.ts` — `AriaAudioSession`)
1. **WebSocket Connection**: `connect()` opens a WebSocket to `ws(s)://<host>/live`.
2. **Dual `AudioContext` Setup**:
   - `inputAudioCtx`: initialized at **16,000 Hz** (`sampleRate: 16000`) — the exact input rate expected by Gemini Live.
   - `outputAudioCtx`: initialized at **24,000 Hz** (`sampleRate: 24000`) — the exact output rate returned by Gemini Live.
3. **Microphone Stream**:
   - Requests mic access via `navigator.mediaDevices.getUserMedia` with `echoCancellation: true`, `noiseSuppression: true`, and `autoGainControl: true`.
   - Connects `MediaStreamAudioSourceNode` → `inputAnalyser` (for waveform visuals) and `ScriptProcessorNode(2048, 1, 1)`.
4. **PCM Encoding & Streaming**:
   - Inside `onaudioprocess`, each `Float32Array` audio frame (`[-1.0, 1.0]`) is converted to **signed 16-bit Little Endian PCM** via `floatTo16BitPCM()`.
   - Encoded to Base64 via `base64ArrayBuffer()` and sent over the WebSocket as:
     ```json
     { "audio": "<base64-pcm-16khz>" }
     ```
5. **Optional Screen/Camera Vision**:
   - `sendVideoFrame(base64Data)` sends compressed JPEG frames over the same `/live` WebSocket:
     ```json
     { "type": "video", "video": "<base64-jpeg>" }
     ```

### B. Node.js Gemini Live Bridge (`server.ts` — `/live`)
1. **SDK & Model**:
   - Uses `@google/genai` (`new GoogleGenAI({ apiKey })`) and opens a live session with `ai.live.connect(...)`.
   - Configured model: `gemini-3.1-flash-live-preview` (declared in `server.ts` for `/live`).
2. **Voice & Modality Config**:
   - `responseModalities: [Modality.AUDIO]`
   - `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName: "Aoede"`
   - `systemInstruction`: defines Aria's persona, tone, multilingual behavior (English/Hindi/Bengali), memory context, and tool-calling rules.
3. **Forwarding Input to Gemini**:
   - When the browser sends `{ audio }`, `server.ts` calls:
     ```ts
     session.sendRealtimeInput({
       audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" }
     });
     ```
   - When the browser sends `{ type: "video", video }`, `server.ts` calls:
     ```ts
     session.sendRealtimeInput({
       video: { data: msg.video, mimeType: "image/jpeg" }
     });
     ```
4. **Receiving Output from Gemini**:
   - Iterates through all `message.serverContent.modelTurn.parts`:
     - If `part.inlineData?.data` is present → forwards `{ type: "audio", audio: part.inlineData.data }` to the browser.
     - If `part.text` is present → forwards `{ type: "transcription", role: "model", text: part.text }`.
   - If `message.serverContent?.interrupted` is true → sends `{ type: "interrupted" }` so the browser immediately stops speaking when the user talks over Aria.
   - If `message.serverContent?.turnComplete` is true → sends `{ type: "turnComplete" }`.
5. **Tool / Function Calling**:
   - Gemini can emit `message.toolCall.functionCalls`.
   - Server-handled tools (like `execute_computer_task`, `saveCustomMemory`, `add_task`, `getCurrentTime`, `getWeather`) execute on the server and reply via `session.sendToolResponse(...)`.
   - Client-handled tools (like `changeBackground`) are forwarded to the browser as `{ type: "toolCall", callId, name, args }`, and the browser sends back `{ type: "toolResponse", id, name, output }`.

### C. Browser Audio Playback & Interruptions (`src/lib/audio.ts`)
1. **Gapless 24kHz Playback (`playAudioPCMChunk`)**:
   - Decodes Base64 → `Uint8Array` → `Float32Array` via `pcm16ToFloats()`.
   - Creates a mono `AudioBuffer` at `24000` Hz and schedules it on `outputAudioCtx` using `this.nextStartTime` (with a `30ms` initial lookahead) so consecutive chunks play smoothly with no clicks or gaps.
   - Routes through `outputGainNode` → `outputAnalyser` (used by `AriaCoreVisualizer.tsx`) → `outputAudioCtx.destination` (speakers).
2. **Instant Interruption (`handleInterruption`)**:
   - When `{ type: "interrupted" }` arrives, all `AudioBufferSourceNode`s in `activeSources` are stopped immediately, `nextStartTime` is reset to `0`, and state returns to `"listening"`.

---

## 3. How to Reuse This Voice System in Another Project

You can reuse this exact voice engine in any web app, Electron app, or standalone widget without keeping the rest of Aria's dashboard.

### Option 1: Minimal Standalone Voice Backend + Frontend
1. **Backend (`server.ts` / Express + `ws`)**:
   - Install `@google/genai`, `express`, `ws`, `dotenv`.
   - Keep only the `/live` WebSocket handler and `ai.live.connect(...)` block from `server.ts`.
   - Set `GEMINI_API_KEY` in `.env`.
2. **Frontend (`src/lib/audio.ts`)**:
   - Copy `src/lib/audio.ts` as-is into your new React/Vite/Next.js project.
   - Instantiate and connect:
     ```ts
     const session = new AriaAudioSession({
       onStateChange: (state) => console.log("Voice state:", state),
       onTranscription: (role, text) => console.log(role, text),
       onToolCall: (name, args, callback) => {
         // Handle custom client-side tools here
         callback({ ok: true });
       },
       onError: (err) => console.error(err),
     });

     await session.connect();
     ```

### Option 2: Customize the Voice, Persona, or Language
- **Change the Voice**: In `server.ts`, change `voiceName: "Aoede"` to another Gemini prebuilt voice (e.g., `"Puck"`, `"Charon"`, `"Kore"`, `"Fenrir"`).
- **Change the Persona**: Replace `baseInstructions` in `server.ts` with your own system prompt (for example: customer support agent, coding tutor, medical/study assistant, or smart-home controller).
- **Text-Free Voice Widget**: You don't need any chat UI—just render a single mic button that calls `session.connect()` / `session.disconnect()`, and optionally bind `session.outputAnalyser` to a canvas waveform.

### Option 3: Connect Your Own APIs / Tools
- Add your own entries to `functionDeclarations` inside `ai.live.connect({ config: { tools: [{ functionDeclarations: [...] }] } })`.
- Handle them in `message.toolCall.functionCalls` by calling your database, REST API, or local script, then return the result with `session.sendToolResponse(...)` so Gemini speaks the answer back to the user automatically.
