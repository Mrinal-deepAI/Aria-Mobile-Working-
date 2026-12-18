import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeDeviceControl, NativePermissions } from '../native/AriaNative';
import DeviceActionEngine from '../services/DeviceActionEngine';

export default function TouchScreen() {
  const [screenInfo, setScreenInfo] = useState(null);
  const [logs, setLogs] = useState([]);

  const refresh = useCallback(async () => {
    const [tree, taskLogs] = await Promise.all([
      NativeDeviceControl.getScreenContent(),
      DeviceActionEngine.getTaskLogs(),
    ]);
    setScreenInfo(tree);
    setLogs(taskLogs);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Text style={styles.title}>Touch & Screen Engine</Text>
      <Text style={styles.subtitle}>Accessibility inspection & verified execution logs</Text>

      <View style={styles.actionsRow}>
        <TouchableOpacity style={styles.btn} onPress={refresh}>
          <Text style={styles.btnText}>Inspect Screen</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.btnSecondary}
          onPress={() => NativePermissions.openAccessibilitySettings()}>
          <Text style={styles.btnText}>Accessibility Settings</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Live Accessibility State</Text>
          {screenInfo?.available ? (
            <>
              <Text style={styles.meta}>
                Foreground Package: {screenInfo.packageName || 'Unknown'}
              </Text>
              <Text style={styles.meta}>
                Semantic Nodes Detected: {screenInfo.elementCount || 0}
              </Text>
            </>
          ) : (
            <Text style={styles.warn}>
              {screenInfo?.reason || 'Accessibility Service is not enabled.'}
            </Text>
          )}
        </View>

        <Text style={styles.sectionTitle}>Verified Execution History ({logs.length})</Text>
        {logs.length === 0 ? (
          <Text style={styles.empty}>No device actions executed yet.</Text>
        ) : (
          logs.map((log) => (
            <View key={log.taskId} style={styles.logCard}>
              <View style={styles.logHeader}>
                <Text style={styles.logAction}>{log.action}</Text>
                <Text
                  style={[
                    styles.logStatus,
                    log.status === 'Completed' ? styles.ok : styles.err,
                  ]}>
                  {log.status}
                </Text>
              </View>
              <Text style={styles.logDesc}>
                {log.verificationResult || log.error || 'No details'}
              </Text>
              <Text style={styles.logTime}>{log.startTime}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050914', paddingHorizontal: 16 },
  title: { color: '#F8FAFC', fontSize: 22, fontWeight: '800', marginTop: 10 },
  subtitle: { color: '#38BDF8', fontSize: 12.5, marginBottom: 12 },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  btn: {
    flex: 1,
    backgroundColor: '#2563EB',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnSecondary: {
    flex: 1,
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  scroll: { paddingBottom: 100 },
  card: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    marginBottom: 14,
  },
  cardTitle: { color: '#F1F5F9', fontSize: 15, fontWeight: '700', marginBottom: 6 },
  meta: { color: '#CBD5E1', fontSize: 13, marginTop: 2 },
  warn: { color: '#FBBF24', fontSize: 13 },
  sectionTitle: { color: '#E2E8F0', fontSize: 14, fontWeight: '700', marginBottom: 8 },
  empty: { color: '#64748B', fontSize: 13 },
  logCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
  },
  logHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  logAction: { color: '#F8FAFC', fontWeight: '700', fontSize: 13.5 },
  logStatus: { fontSize: 12, fontWeight: '700' },
  ok: { color: '#34D399' },
  err: { color: '#F87171' },
  logDesc: { color: '#CBD5E1', fontSize: 12.5, marginTop: 4 },
  logTime: { color: '#64748B', fontSize: 11, marginTop: 4 },
});
