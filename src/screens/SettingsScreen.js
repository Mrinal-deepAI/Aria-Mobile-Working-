import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import GeminiService from '../services/GeminiService';
import {
  ariaBackgroundEmitter,
  NativeBackground,
  NativePermissions,
} from '../native/AriaNative';

export default function SettingsScreen({ onBackgroundConfigChange }) {
  const [apiKey, setApiKey] = useState('');
  const [settings, setSettings] = useState({});
  const [usage, setUsage] = useState({ requests: 0, totalTokens: 0 });
  const [bgStatus, setBgStatus] = useState({ state: 'STOPPED', isRunning: false });
  const [verifying, setVerifying] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    Promise.all([
      GeminiService.getApiKey(),
      GeminiService.getSettings(),
      GeminiService.getUsageStats(),
      NativeBackground.getStatus(),
    ]).then(([k, s, u, bg]) => {
      setApiKey(k);
      setSettings(s);
      setUsage(u);
      setBgStatus(bg);
    });

    const sub = ariaBackgroundEmitter?.addListener(
      'AriaBackgroundStateChanged',
      (st) => {
        setBgStatus(st);
        if (!st.isRunning && st.state === 'STOPPED') {
          GeminiService.saveSettings({ backgroundModeEnabled: false }).then(setSettings);
        }
      },
    );
    return () => sub?.remove();
  }, []);

  const updateSetting = async (patch) => {
    const updated = await GeminiService.saveSettings(patch);
    setSettings(updated);
    onBackgroundConfigChange?.(updated);
    if ('edgeLightingEnabled' in patch || 'edgeLightingIntensity' in patch) {
      await NativeBackground.updateEdgeLighting(
        updated.edgeLightingEnabled !== false,
        updated.edgeLightingIntensity ?? 1.0,
      );
    }
  };

  const handleSaveAndVerifyApi = async () => {
    setVerifying(true);
    setStatusMsg('');
    await GeminiService.setApiKey(apiKey.trim());
    const res = await GeminiService.verifyApiKey(apiKey.trim());
    setVerifying(false);
    setStatusMsg(res.ok ? `Verified (${res.model})` : `Error: ${res.error}`);
    setUsage(await GeminiService.getUsageStats());
  };

  const handleToggleBackgroundService = async (enabled) => {
    await updateSetting({ backgroundModeEnabled: enabled });
    if (enabled) {
      await NativeBackground.startBackgroundMode(
        settings.edgeLightingEnabled !== false,
        settings.edgeLightingIntensity ?? 1.0,
      );
    } else {
      await NativeBackground.stopBackgroundMode();
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Text style={styles.title}>ARIA Settings</Text>
      <Text style={styles.subtitle}>API, Voice, Background Mode & Neon Edge Lighting</Text>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Google Gemini API Configuration</Text>
          <Text style={styles.label}>API Key (Encrypted)</Text>
          <TextInput
            style={styles.input}
            value={apiKey}
            onChangeText={setApiKey}
            placeholder="AIzaSy..."
            placeholderTextColor="#64748B"
            secureTextEntry
            autoCapitalize="none"
          />
          {statusMsg ? (
            <Text
              style={[
                styles.status,
                statusMsg.startsWith('Error:') && styles.statusErr,
              ]}>
              {statusMsg}
            </Text>
          ) : null}
          <TouchableOpacity
            style={styles.btn}
            onPress={handleSaveAndVerifyApi}
            disabled={verifying}>
            {verifying ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <Text style={styles.btnText}>Save & Verify Connection</Text>
            )}
          </TouchableOpacity>
          <Text style={styles.usage}>
            API Requests: {usage.requests} • Total Tokens: {usage.totalTokens}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Voice & Language</Text>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Gemini Live Audio (16k/24k PCM)</Text>
            <Switch
              value={settings.voiceMode !== 'native'}
              onValueChange={(v) => updateSetting({ voiceMode: v ? 'live' : 'native' })}
            />
          </View>
          <Text style={styles.label}>Speech Language (e.g. en-IN, hi-IN, bn-IN)</Text>
          <TextInput
            style={styles.input}
            value={settings.language || 'en-IN'}
            onChangeText={(v) => updateSetting({ language: v })}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Background Mode & Neon Edge Lighting</Text>
          <Text style={styles.usage}>
            Service: {bgStatus.state || 'STOPPED'} • Edge Lighting:{' '}
            {bgStatus.isEdgeLightingVisible ? 'ON' : 'OFF'} • Wake-Word:{' '}
            {bgStatus.wakeWordActive ? 'ACTIVE' : 'IDLE'}
          </Text>
          {bgStatus.lastError ? (
            <Text style={[styles.status, styles.statusErr]}>{bgStatus.lastError}</Text>
          ) : null}
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>Enable Background Service</Text>
              <Text style={styles.meta}>
                Stops videos in background & runs foreground service
              </Text>
            </View>
            <Switch
              value={Boolean(settings.backgroundModeEnabled)}
              onValueChange={handleToggleBackgroundService}
            />
          </View>

          <View style={[styles.row, { marginTop: 12 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>SMS &amp; WhatsApp Information</Text>
              <Text style={styles.meta}>
                Announce incoming WhatsApp &amp; SMS messages aloud
              </Text>
            </View>
            <Switch
              value={settings.smsInformationEnabled !== false}
              onValueChange={(v) => updateSetting({ smsInformationEnabled: v })}
            />
          </View>

          <View style={[styles.row, { marginTop: 12 }]}>
            <Text style={styles.rowLabel}>Rainbow Neon Edge Lighting</Text>
            <Switch
              value={settings.edgeLightingEnabled !== false}
              onValueChange={(v) => updateSetting({ edgeLightingEnabled: v })}
            />
          </View>

          <View style={styles.intensityRow}>
            <Text style={styles.rowLabel}>Edge Glow Intensity</Text>
            <View style={styles.intensityBtns}>
              {[0.5, 1.0, 1.4].map((val) => (
                <TouchableOpacity
                  key={val}
                  style={[
                    styles.chip,
                    (settings.edgeLightingIntensity ?? 1.0) === val && styles.chipActive,
                  ]}
                  onPress={() => updateSetting({ edgeLightingIntensity: val })}>
                  <Text style={styles.chipText}>
                    {val === 0.5 ? 'Soft' : val === 1.0 ? 'Normal' : 'Max'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>System & Android Settings Shortcuts</Text>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={() => NativePermissions.openOverlaySettings()}>
            <Text style={styles.linkText}>Display Over Other Apps (Edge Lighting)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={() => NativePermissions.openAccessibilitySettings()}>
            <Text style={styles.linkText}>ARIA Accessibility Service</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={() => NativePermissions.openNotificationListenerSettings()}>
            <Text style={styles.linkText}>Notification Access</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.linkBtn}
            onPress={() => NativePermissions.openBatteryOptimizationSettings()}>
            <Text style={styles.linkText}>Battery Optimization Exemption</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050914', paddingHorizontal: 16 },
  title: { color: '#F8FAFC', fontSize: 22, fontWeight: '800', marginTop: 10 },
  subtitle: { color: '#38BDF8', fontSize: 12.5, marginBottom: 12 },
  scroll: { paddingBottom: 100 },
  card: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
  },
  cardTitle: { color: '#F1F5F9', fontSize: 15, fontWeight: '700', marginBottom: 8 },
  label: { color: '#94A3B8', fontSize: 12, marginTop: 8, marginBottom: 4 },
  input: {
    backgroundColor: 'rgba(5, 9, 20, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
    borderRadius: 10,
    color: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  status: { color: '#34D399', fontSize: 12.5, marginTop: 8 },
  statusErr: { color: '#F87171' },
  btn: {
    backgroundColor: '#2563EB',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 12,
  },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  usage: { color: '#94A3B8', fontSize: 11.5, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowLabel: { color: '#E2E8F0', fontSize: 13.5, fontWeight: '600' },
  meta: { color: '#94A3B8', fontSize: 11.5, marginTop: 2 },
  intensityRow: { marginTop: 12 },
  intensityBtns: { flexDirection: 'row', gap: 8, marginTop: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.3)',
  },
  chipActive: { backgroundColor: '#2563EB', borderColor: '#60A5FA' },
  chipText: { color: '#F8FAFC', fontSize: 12, fontWeight: '600' },
  linkBtn: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.14)',
  },
  linkText: { color: '#38BDF8', fontSize: 13.5, fontWeight: '600' },
});
