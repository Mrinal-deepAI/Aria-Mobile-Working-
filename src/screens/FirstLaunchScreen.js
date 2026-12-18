import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PermissionManager from '../services/PermissionManager';
import GeminiService from '../services/GeminiService';
import { AriaLogoBadge } from '../components/AriaIcons';

export default function FirstLaunchScreen({ onComplete }) {
  const [step, setStep] = useState(1); // 1 = Permissions, 2 = API Config
  const [report, setReport] = useState({ items: [], summary: { granted: 0, total: 15 } });
  const [apiKey, setApiKey] = useState('');
  const [bridgeUrl, setBridgeUrl] = useState('');
  const [userName, setUserName] = useState('Mrinal');
  const [verifying, setVerifying] = useState(false);
  const [verifyStatus, setVerifyStatus] = useState(null);

  const loadPermissions = async () => {
    const r = await PermissionManager.getPermissionReport();
    setReport(r);
  };

  useEffect(() => {
    loadPermissions();
    GeminiService.getApiKey().then((k) => {
      if (k) setApiKey(k);
    });
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        loadPermissions();
      }
    });
    return () => sub.remove();
  }, []);

  const handleRequest = async (item) => {
    await PermissionManager.requestPermissionItem(item);
    await loadPermissions();
  };

  const handleVerifyAndFinish = async () => {
    if (!apiKey.trim() && !bridgeUrl.trim()) {
      setVerifyStatus({ ok: false, text: 'Enter your Google Gemini API Key (or Live Bridge URL).' });
      return;
    }
    setVerifying(true);
    setVerifyStatus(null);
    await GeminiService.setApiKey(apiKey.trim());
    if (bridgeUrl.trim()) {
      await GeminiService.setBridgeUrl(bridgeUrl.trim());
    }
    await GeminiService.saveSettings({ userName: userName.trim() || 'Mrinal' });

    if (apiKey.trim()) {
      const res = await GeminiService.verifyApiKey(apiKey.trim());
      setVerifying(false);
      if (!res.ok) {
        setVerifyStatus({ ok: false, text: `Verification failed: ${res.error}` });
        return;
      }
      setVerifyStatus({ ok: true, text: `Connected to ${res.model}` });
      setTimeout(() => onComplete(), 500);
    } else {
      setVerifying(false);
      onComplete();
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <AriaLogoBadge size={44} />
        <View style={styles.headerText}>
          <Text style={styles.title}>ARIA Setup</Text>
          <Text style={styles.subtitle}>
            {step === 1
              ? `Step 1 of 2 • Permissions (${report.summary.granted}/${report.summary.total})`
              : 'Step 2 of 2 • Google Gemini AI Configuration'}
          </Text>
        </View>
      </View>

      {step === 1 ? (
        <>
          <Text style={styles.infoBanner}>
            ARIA requests each permission individually. You can skip optional permissions and continue with available features.
          </Text>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {report.items.map((item) => (
              <View key={item.id} style={styles.card}>
                <View style={styles.cardInfo}>
                  <Text style={styles.cardTitle}>{item.title}</Text>
                  <Text style={styles.cardPurpose}>{item.purpose}</Text>
                  <Text
                    style={[
                      styles.badge,
                      item.granted ? styles.badgeOk : styles.badgeWarn,
                    ]}>
                    {item.granted
                      ? item.type === 'manual'
                        ? 'Enabled'
                        : 'Granted'
                      : item.status === 'permanently_denied'
                      ? 'Permanently Denied (Open Settings)'
                      : item.type === 'manual'
                      ? 'Manual Settings Required'
                      : 'Not Granted'}
                  </Text>
                </View>
                {!item.granted && item.type !== 'capability' && (
                  <TouchableOpacity
                    style={styles.allowBtn}
                    onPress={() => handleRequest(item)}>
                    <Text style={styles.allowBtnText}>
                      {item.type === 'manual' ? 'Settings' : 'Allow'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </ScrollView>
          <TouchableOpacity style={styles.primaryBtn} onPress={() => setStep(2)}>
            <Text style={styles.primaryBtnText}>Continue to AI Setup</Text>
          </TouchableOpacity>
        </>
      ) : (
        <ScrollView style={styles.list} contentContainerStyle={styles.apiContainer}>
          <Text style={styles.label}>Your Name (for ARIA greeting)</Text>
          <TextInput
            style={styles.input}
            value={userName}
            onChangeText={setUserName}
            placeholder="Mrinal"
            placeholderTextColor="#64748B"
          />

          <Text style={styles.label}>Google Gemini API Key (Stored Encrypted)</Text>
          <TextInput
            style={styles.input}
            value={apiKey}
            onChangeText={setApiKey}
            placeholder="AIzaSy..."
            placeholderTextColor="#64748B"
            secureTextEntry
            autoCapitalize="none"
          />

          <Text style={styles.label}>Optional Voice Bridge WebSocket URL (from VOICE_ARCHITECTURE.md)</Text>
          <TextInput
            style={styles.input}
            value={bridgeUrl}
            onChangeText={setBridgeUrl}
            placeholder="ws://192.168.1.x:3000/live (optional)"
            placeholderTextColor="#64748B"
            autoCapitalize="none"
          />

          {verifyStatus && (
            <Text
              style={[
                styles.verifyMsg,
                verifyStatus.ok ? styles.verifyOk : styles.verifyErr,
              ]}>
              {verifyStatus.text}
            </Text>
          )}

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={handleVerifyAndFinish}
            disabled={verifying}>
            {verifying ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>Verify & Launch ARIA</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity style={styles.secondaryBtn} onPress={() => setStep(1)}>
            <Text style={styles.secondaryBtnText}>Back to Permissions</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.skipBtn} onPress={onComplete}>
            <Text style={styles.skipBtnText}>Configure Later in Settings</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050914', paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  headerText: { marginLeft: 12 },
  title: { color: '#F8FAFC', fontSize: 22, fontWeight: '800' },
  subtitle: { color: '#38BDF8', fontSize: 13, marginTop: 2 },
  infoBanner: {
    color: '#CBD5E1',
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    fontSize: 12.5,
    marginBottom: 10,
  },
  list: { flex: 1 },
  listContent: { paddingBottom: 16 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 14,
    padding: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.18)',
  },
  cardInfo: { flex: 1, paddingRight: 10 },
  cardTitle: { color: '#F1F5F9', fontSize: 14.5, fontWeight: '700' },
  cardPurpose: { color: '#94A3B8', fontSize: 12, marginTop: 3 },
  badge: { fontSize: 11, fontWeight: '600', marginTop: 5 },
  badgeOk: { color: '#34D399' },
  badgeWarn: { color: '#FBBF24' },
  allowBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  allowBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  primaryBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    marginVertical: 12,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.3)',
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    marginBottom: 10,
  },
  secondaryBtnText: { color: '#CBD5E1', fontSize: 14, fontWeight: '600' },
  skipBtn: { alignItems: 'center', paddingVertical: 8 },
  skipBtnText: { color: '#64748B', fontSize: 13 },
  apiContainer: { paddingTop: 8, paddingBottom: 30 },
  label: { color: '#CBD5E1', fontSize: 13, fontWeight: '600', marginBottom: 6, marginTop: 12 },
  input: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    borderRadius: 12,
    color: '#F8FAFC',
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  verifyMsg: { marginTop: 12, fontSize: 13, fontWeight: '600' },
  verifyOk: { color: '#34D399' },
  verifyErr: { color: '#F87171' },
});
