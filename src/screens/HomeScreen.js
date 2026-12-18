import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Animated,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import AriaVideoStage from '../components/AriaVideoStage';
import { AriaLogoBadge, CrownIcon, MicIcon } from '../components/AriaIcons';
import VoiceEngine, { VOICE_STATES } from '../services/VoiceEngine';
import GeminiService from '../services/GeminiService';
import { TASK_STATES } from '../services/DeviceActionEngine';
import { PLAN_STATUS } from '../services/TaskPlanner';
import { ariaBackgroundEmitter, NativeBackground } from '../native/AriaNative';

const LEFT_BARS = [4, 8, 14, 10, 20, 14, 24, 18, 12, 7];
const RIGHT_BARS = [7, 12, 18, 24, 14, 20, 10, 14, 8, 4];

export default function HomeScreen({ isBackgroundMode }) {
  const [animState, setAnimState] = useState('still');
  const [voiceState, setVoiceState] = useState(VOICE_STATES.IDLE);
  const [taskState, setTaskState] = useState(TASK_STATES.IDLE);
  const [bgStatusLabel, setBgStatusLabel] = useState('Background Ready');
  const [activePlan, setActivePlan] = useState(null);
  const [userName, setUserName] = useState('Mrinal');
  const [bubbleText, setBubbleText] = useState(
    "Hello Mrinal! 👋\nI'm ARIA. How can I help you today?",
  );
  const [isOnline, setIsOnline] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [confirmation, setConfirmation] = useState(null);
  const [showTextInput, setShowTextInput] = useState(false);
  const [typedCommand, setTypedCommand] = useState('');

  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    GeminiService.getSettings().then((s) => {
      if (s?.userName) {
        setUserName(s.userName);
        setBubbleText(`Hello ${s.userName}! 👋\nI'm ARIA. How can I help you today?`);
      }
    });

    const unsub = VoiceEngine.subscribe((evt) => {
      if (evt.type === 'animState') setAnimState(evt.state);
      if (evt.type === 'voiceState') setVoiceState(evt.state);
      if (evt.type === 'taskState') setTaskState(evt.state);
      if (evt.type === 'plan') setActivePlan(evt.plan);
      if (evt.type === 'audioLevel') setAudioLevel(evt.level || 0);
      if (evt.type === 'message' && evt.text) {
        setBubbleText(evt.text);
      }
      if (evt.type === 'progress' && evt.text) {
        setBubbleText(evt.text);
      }
      if (evt.type === 'partial' && evt.text) {
        setBubbleText(`"${evt.text}"`);
      }
      if (evt.type === 'error' && evt.message) {
        setBubbleText(evt.message);
      }
      if (evt.type === 'confirmation') {
        setConfirmation({ prompt: evt.prompt, name: evt.name });
      }
      if (evt.type === 'confirmationCleared') {
        setConfirmation(null);
      }
    });

    NativeBackground.getStatus().then((st) => {
      if (st?.state === 'RUNNING') setBgStatusLabel('Background Active');
      else if (st?.state === 'ERROR') setBgStatusLabel('Background Error');
      else setBgStatusLabel('Background Ready');
    });

    const bgSub = ariaBackgroundEmitter?.addListener('AriaBackgroundStateChanged', (st) => {
      if (st.state === 'STARTING') setBgStatusLabel('Starting Background Mode');
      else if (st.state === 'RUNNING') setBgStatusLabel('Background Active');
      else if (st.state === 'STOPPING') setBgStatusLabel('Stopping Background Mode');
      else if (st.state === 'ERROR') setBgStatusLabel('Background Error');
      else setBgStatusLabel('Background Stopped');
    });

    const wakeSub = ariaBackgroundEmitter?.addListener('AriaWakeWordDetected', async () => {
      await VoiceEngine.speakNaturally('হ্যাঁ, বলো। আমি শুনছি।');
      if (!VoiceEngine.isLiveConnected) {
        await VoiceEngine.toggleVoiceSession();
      }
    });

    return () => {
      unsub();
      bgSub?.remove();
      wakeSub?.remove();
    };
  }, []);

  useEffect(() => {
    if (
      voiceState === VOICE_STATES.LISTENING ||
      voiceState === VOICE_STATES.RECORDING ||
      voiceState === VOICE_STATES.SPEAKING ||
      animState === 'talking'
    ) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.09, duration: 550, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1.0, duration: 550, useNativeDriver: true }),
        ]),
      );
      loop.start();
      return () => loop.stop();
    } else {
      pulseAnim.setValue(1);
    }
  }, [voiceState, animState, pulseAnim]);

  const handleCloseAndRunBackground = async () => {
    setBgStatusLabel('Starting Background Mode');
    const settings = await GeminiService.saveSettings({ backgroundModeEnabled: true });
    const res = await NativeBackground.startBackgroundMode(
      settings.edgeLightingEnabled !== false,
      settings.edgeLightingIntensity ?? 1.0,
    );
    if (res?.started) {
      setTimeout(async () => {
        const st = await NativeBackground.getStatus();
        if (st?.isRunning) {
          setBgStatusLabel('Background Active');
          await NativeBackground.minimizeAppToBackground();
        } else {
          setBgStatusLabel('Background Error');
          setBubbleText(st?.lastError || 'Could not start Background Mode. Check Mic & Overlay permissions.');
        }
      }, 450);
    } else {
      setBgStatusLabel('Background Error');
    }
  };

  const handleMicPress = () => {
    VoiceEngine.toggleVoiceSession();
  };

  const handleSendTyped = async () => {
    const cmd = typedCommand.trim();
    if (!cmd) return;
    setTypedCommand('');
    setShowTextInput(false);
    await VoiceEngine.processTextCommand(cmd, { speakReply: true });
  };

  const isListening =
    voiceState === VOICE_STATES.LISTENING ||
    voiceState === VOICE_STATES.RECORDING ||
    taskState === TASK_STATES.LISTENING;
  const statusLabel =
    voiceState === VOICE_STATES.RECORDING
      ? 'Recording... (Speech Detected)'
      : isListening
      ? 'Listening... (Bengali / English)'
      : voiceState === VOICE_STATES.GENERATING_SPEECH
      ? 'Preparing Aoede Voice...'
      : voiceState === VOICE_STATES.PROCESSING || animState === 'thinking'
      ? 'Thinking & Planning...'
      : voiceState === VOICE_STATES.SPEAKING || animState === 'talking'
      ? 'Speaking (Aoede)...'
      : voiceState === VOICE_STATES.ERROR
      ? 'Voice Error — Tap to Retry'
      : 'Tap to Speak';

  return (
    <View style={styles.root}>
      {/* Fullscreen Animated Video Stage */}
      <AriaVideoStage state={animState} isBackgroundMode={isBackgroundMode} />

      {/* Subtle bottom gradient for legibility matching App Main UI.jpeg */}
      <LinearGradient
        colors={['rgba(5,9,20,0.45)', 'transparent', 'rgba(5,9,20,0.82)']}
        locations={[0, 0.42, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <SafeAreaView style={styles.safeArea} edges={['top']}>
        {/* Top Header Bar */}
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <AriaLogoBadge size={44} />
            <View style={styles.brandTextWrap}>
              <Text style={styles.brandTitle}>ARIA</Text>
              <Text style={styles.brandSub}>Your Personal Assistant</Text>
              <View style={styles.brandUnderline} />
            </View>
          </View>

          <View style={styles.pillsRow}>
            <View style={styles.statusPill}>
              <View
                style={[
                  styles.onlineDot,
                  { backgroundColor: isOnline ? '#22C55E' : '#EF4444' },
                ]}
              />
              <Text style={styles.pillText}>{isOnline ? 'Online' : 'Offline'}</Text>
            </View>
            <View style={styles.proPill}>
              <CrownIcon size={13} color="#FBBF24" />
              <Text style={styles.proText}>Pro</Text>
            </View>
          </View>
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.bottomSection}>
          {/* Compact Task Progress Panel */}
          {activePlan && activePlan.steps?.length > 0 && (
            <View style={styles.planCard}>
              <View style={styles.planHeader}>
                <Text style={styles.planTitle} numberOfLines={1}>
                  {activePlan.title}
                </Text>
                <TouchableOpacity onPress={() => setActivePlan(null)}>
                  <Text style={styles.planClose}>✕</Text>
                </TouchableOpacity>
              </View>
              {activePlan.steps.map((step) => {
                const icon =
                  step.status === PLAN_STATUS.COMPLETED
                    ? '✓'
                    : step.status === PLAN_STATUS.FAILED
                    ? '✕'
                    : step.status === PLAN_STATUS.IN_PROGRESS
                    ? '⟳'
                    : '○';
                const color =
                  step.status === PLAN_STATUS.COMPLETED
                    ? '#34D399'
                    : step.status === PLAN_STATUS.FAILED
                    ? '#F87171'
                    : step.status === PLAN_STATUS.IN_PROGRESS
                    ? '#38BDF8'
                    : '#94A3B8';
                return (
                  <View key={step.taskId} style={styles.planStepRow}>
                    <Text style={[styles.planIcon, { color }]}>{icon}</Text>
                    <Text style={styles.planStepText} numberOfLines={1}>
                      {step.description}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {/* Confirmation Card when sensitive action needs user approval */}
          {confirmation && (
            <View style={styles.confirmCard}>
              <Text style={styles.confirmTitle}>Confirmation Required</Text>
              <Text style={styles.confirmText}>{confirmation.prompt}</Text>
              <View style={styles.confirmActions}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => VoiceEngine.resolveConfirmation(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.approveBtn}
                  onPress={() => VoiceEngine.resolveConfirmation(true)}>
                  <Text style={styles.approveBtnText}>Confirm & Execute</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Greeting / Response Bubble */}
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => setShowTextInput((prev) => !prev)}
            style={styles.bubbleRow}>
            <AriaLogoBadge size={42} />
            <View style={styles.chatBubble}>
              <Text style={styles.chatText} numberOfLines={4}>
                {bubbleText}
              </Text>
            </View>
          </TouchableOpacity>

          {/* Optional quick text input */}
          {showTextInput && (
            <View style={styles.textInputBar}>
              <TextInput
                style={styles.textInput}
                value={typedCommand}
                onChangeText={setTypedCommand}
                placeholder={`Ask ARIA anything, ${userName}...`}
                placeholderTextColor="#94A3B8"
                onSubmitEditing={handleSendTyped}
                returnKeyType="send"
              />
              <TouchableOpacity style={styles.sendBtn} onPress={handleSendTyped}>
                <Text style={styles.sendBtnText}>Send</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Voice Input Bar with Waveforms & Glowing Mic */}
          <View style={styles.voiceBar}>
            <View style={styles.waveGroup}>
              {LEFT_BARS.map((h, idx) => {
                const dyn = isListening || animState === 'talking' ? 1 + audioLevel * 1.4 : 1;
                return (
                  <View
                    key={`l_${idx}`}
                    style={[
                      styles.waveBarLeft,
                      { height: Math.min(34, h * dyn) },
                    ]}
                  />
                );
              })}
            </View>

            <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={handleMicPress}
                style={[
                  styles.micButton,
                  isListening && styles.micButtonActive,
                ]}>
                <MicIcon size={28} color="#FFFFFF" />
              </TouchableOpacity>
            </Animated.View>

            <View style={styles.waveGroup}>
              {RIGHT_BARS.map((h, idx) => {
                const dyn = isListening || animState === 'talking' ? 1 + audioLevel * 1.4 : 1;
                return (
                  <View
                    key={`r_${idx}`}
                    style={[
                      styles.waveBarRight,
                      { height: Math.min(34, h * dyn) },
                    ]}
                  />
                );
              })}
            </View>
          </View>

          <Text style={styles.tapLabel}>{statusLabel}</Text>

          {/* Close the App & Run in Background Button + Real Service Status */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handleCloseAndRunBackground}
            style={styles.bgRunBtn}>
            <Text style={styles.bgRunBtnText}>CLOSE THE APP &amp; RUN IN BACKGROUND</Text>
            <Text style={styles.bgStatusSub}>{bgStatusLabel}</Text>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050914' },
  safeArea: { flex: 1, justifyContent: 'space-between' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  brandTextWrap: { marginLeft: 10 },
  brandTitle: {
    color: '#F8FAFC',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 1,
  },
  brandSub: {
    color: '#BAE6FD',
    fontSize: 11.5,
    fontStyle: 'italic',
    marginTop: -2,
  },
  brandUnderline: {
    height: 2,
    width: 118,
    backgroundColor: '#38BDF8',
    marginTop: 2,
    borderRadius: 2,
    shadowColor: '#38BDF8',
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  pillsRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  onlineDot: { width: 7, height: 7, borderRadius: 4, marginRight: 5 },
  pillText: { color: '#E2E8F0', fontSize: 11.5, fontWeight: '600' },
  proPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.45)',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 4,
  },
  proText: { color: '#FDE68A', fontSize: 11.5, fontWeight: '700' },
  bottomSection: {
    paddingHorizontal: 14,
    paddingBottom: 92,
  },
  confirmCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderWidth: 1,
    borderColor: '#38BDF8',
    borderRadius: 16,
    padding: 12,
    marginBottom: 10,
  },
  planCard: {
    backgroundColor: 'rgba(10, 18, 40, 0.84)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  planHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  planTitle: { color: '#38BDF8', fontSize: 12, fontWeight: '800', flex: 1 },
  planClose: { color: '#94A3B8', fontSize: 13, paddingLeft: 8 },
  planStepRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 1.5 },
  planIcon: { fontSize: 12, fontWeight: '800', width: 16 },
  planStepText: { color: '#E2E8F0', fontSize: 11.5, flex: 1 },
  confirmTitle: { color: '#38BDF8', fontSize: 12, fontWeight: '800' },
  confirmText: { color: '#F1F5F9', fontSize: 13.5, marginTop: 4 },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 10 },
  cancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(148, 163, 184, 0.2)',
  },
  cancelBtnText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600' },
  approveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#2563EB',
  },
  approveBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  bubbleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  chatBubble: {
    flex: 1,
    marginLeft: 10,
    backgroundColor: 'rgba(20, 32, 66, 0.68)',
    borderWidth: 1,
    borderColor: 'rgba(125, 211, 252, 0.35)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  chatText: {
    color: '#F8FAFC',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  textInputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    borderRadius: 14,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  textInput: { flex: 1, color: '#F8FAFC', fontSize: 13.5, paddingVertical: 8 },
  sendBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9,
  },
  sendBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  voiceBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(26, 41, 82, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(147, 197, 253, 0.32)',
    borderRadius: 40,
    paddingHorizontal: 18,
    height: 66,
  },
  waveGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  waveBarLeft: {
    width: 3,
    borderRadius: 2,
    backgroundColor: '#38BDF8',
  },
  waveBarRight: {
    width: 3,
    borderRadius: 2,
    backgroundColor: '#A855F7',
  },
  micButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#1D4ED8',
    borderWidth: 3,
    borderColor: '#60A5FA',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#38BDF8',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 16,
    elevation: 12,
  },
  micButtonActive: {
    backgroundColor: '#0284C7',
    borderColor: '#34D399',
  },
  tapLabel: {
    color: '#E2E8F0',
    fontSize: 13,
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 8,
  },
  bgRunBtn: {
    marginTop: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.45)',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  bgRunBtnText: {
    color: '#38BDF8',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  bgStatusSub: {
    color: '#CBD5E1',
    fontSize: 10.5,
    marginTop: 2,
  },
});
