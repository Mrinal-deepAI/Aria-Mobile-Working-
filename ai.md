# AI & Developer Instructions — ARIA Mobile App

## CRITICAL RULE: DO NOT MODIFY THE VOICE SYSTEM

The voice system in this repository is **verified, working, and locked**.

**DO NOT change, refactor, replace, or "improve" ANY code related to voice, audio recording, speech recognition, Gemini Live WebSocket streaming, or `Aoede` audio playback.**

### Locked Voice Files & Symbols (DO NOT TOUCH)

1. **`android/app/src/main/java/com/ariaapp/AriaLiveAudioModule.kt`**
   - Do not modify `connectLiveSession`, `sendGeminiSetup`, `handleIncomingMessage`, `onMessage(ws, bytes: ByteString)`, `playBase64Pcm24k`, `speakViaGeminiLive`, `startMicCapture16k`, `sendAudioChunk`, `initAudioTrack24k`, or `stopAudioPlayback`.
   - Do not re-introduce Android `TextToSpeech` (`android.speech.tts.TextToSpeech`).

2. **`src/services/VoiceEngine.js`**
   - Do not modify `VOICE_STATES`, `speakNaturally`, `toggleVoiceSession`, `handleLiveToolCall`, or `AriaAudioLevel` / `AriaLive*` event listeners.

3. **`src/services/GeminiService.js` (Voice & TTS sections)**
   - Do not change `DEFAULT_LIVE_MODEL` (`gemini-3.1-flash-live-preview`), `DEFAULT_TTS_MODEL` (`gemini-2.5-flash-preview-tts`), `voiceName` (`Aoede`), or `synthesizeNeuralSpeech`.

4. **`src/native/AriaNative.js` (`ariaAudioEmitter` & `NativeLiveAudio`)**
   - Do not alter the native audio bridge methods or event emitter signatures.

5. **`VOICE_ARCHITECTURE.md`**
   - Keep intact as the canonical reference for the `16kHz PCM` input / `24kHz PCM` `Aoede` output architecture.

---

### General Guidelines for Future Changes
- Only modify UI, task automation, permissions, or background overlay features outside the locked voice pipeline.
- Never replace Gemini Neural `Aoede` audio with system `TextToSpeech`.
- Always test on a real Android device before committing changes.
