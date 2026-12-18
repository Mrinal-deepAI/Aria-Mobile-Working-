import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SecureVault } from '../native/AriaNative';
import GeminiService from '../services/GeminiService';

const PIN_KEY = 'aria_app_pin_hash_v1';

function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export default function LockScreen() {
  const [hasPin, setHasPin] = useState(false);
  const [locked, setLocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmSensitive, setConfirmSensitive] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    SecureVault.getItem(PIN_KEY).then((val) => {
      if (val) setHasPin(true);
    });
    GeminiService.getSettings().then((s) => {
      setConfirmSensitive(s.confirmSensitiveActions !== false);
    });
  }, []);

  const handleSetPin = async () => {
    if (pinInput.length < 4) {
      setStatusMsg('Enter at least a 4-digit PIN.');
      return;
    }
    await SecureVault.setItem(PIN_KEY, simpleHash(pinInput));
    setHasPin(true);
    setPinInput('');
    setStatusMsg('PIN saved securely in Android Keystore.');
  };

  const handleVerifyOrUnlock = async () => {
    const stored = await SecureVault.getItem(PIN_KEY);
    if (stored === simpleHash(pinInput)) {
      setLocked(false);
      setPinInput('');
      setStatusMsg('ARIA unlocked.');
    } else {
      setStatusMsg('Incorrect PIN.');
    }
  };

  const handleRemovePin = async () => {
    await SecureVault.removeItem(PIN_KEY);
    setHasPin(false);
    setLocked(false);
    setStatusMsg('App PIN removed.');
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Text style={styles.title}>ARIA Security & Lock</Text>
      <Text style={styles.subtitle}>Encrypted PIN protection & sensitive action guard</Text>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Confirm Sensitive Actions</Text>
            <Text style={styles.meta}>
              Require explicit approval before sending WhatsApp/SMS or making calls.
            </Text>
          </View>
          <Switch
            value={confirmSensitive}
            onValueChange={async (v) => {
              setConfirmSensitive(v);
              await GeminiService.saveSettings({ confirmSensitiveActions: v });
            }}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>
          {locked ? 'ARIA is Locked' : hasPin ? 'App PIN Enabled' : 'Set App Security PIN'}
        </Text>
        <TextInput
          style={styles.input}
          value={pinInput}
          onChangeText={setPinInput}
          placeholder={hasPin ? 'Enter PIN' : 'Create 4+ digit PIN'}
          placeholderTextColor="#64748B"
          keyboardType="number-pad"
          secureTextEntry
        />
        {statusMsg ? <Text style={styles.status}>{statusMsg}</Text> : null}

        <View style={styles.btnRow}>
          {!hasPin ? (
            <TouchableOpacity style={styles.btn} onPress={handleSetPin}>
              <Text style={styles.btnText}>Save PIN</Text>
            </TouchableOpacity>
          ) : locked ? (
            <TouchableOpacity style={styles.btn} onPress={handleVerifyOrUnlock}>
              <Text style={styles.btnText}>Unlock</Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity style={styles.btn} onPress={() => setLocked(true)}>
                <Text style={styles.btnText}>Lock Now</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnDanger} onPress={handleRemovePin}>
                <Text style={styles.btnText}>Remove PIN</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050914', paddingHorizontal: 16 },
  title: { color: '#F8FAFC', fontSize: 22, fontWeight: '800', marginTop: 10 },
  subtitle: { color: '#38BDF8', fontSize: 12.5, marginBottom: 14 },
  card: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
    marginBottom: 14,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  cardTitle: { color: '#F1F5F9', fontSize: 15, fontWeight: '700' },
  meta: { color: '#94A3B8', fontSize: 12, marginTop: 4 },
  input: {
    backgroundColor: 'rgba(5, 9, 20, 0.8)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    borderRadius: 10,
    color: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10,
  },
  status: { color: '#38BDF8', fontSize: 12.5, marginTop: 8 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: {
    flex: 1,
    backgroundColor: '#2563EB',
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDanger: {
    flex: 1,
    backgroundColor: '#DC2626',
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnText: { color: '#FFFFFF', fontWeight: '700' },
});
