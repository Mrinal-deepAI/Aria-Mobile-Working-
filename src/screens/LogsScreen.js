import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DeviceActionEngine from '../services/DeviceActionEngine';
import GeminiService from '../services/GeminiService';
import PermissionManager from '../services/PermissionManager';
import { NativeBackground } from '../native/AriaNative';

function getFailureDiagnosis(log, perms) {
  const err = (log.error || log.verificationResult || '').toLowerCase();
  if (err.includes('accessibility')) {
    return 'Accessibility Service is disabled. Enable ARIA in Android Settings → Accessibility.';
  }
  if (err.includes('contacts')) {
    return 'Contacts permission missing. Allow Contacts permission so ARIA can resolve phone numbers.';
  }
  if (err.includes('notification')) {
    return 'Notification Access is disabled. Enable ARIA in Notification Access settings.';
  }
  if (err.includes('not installed')) {
    return 'Target app is not installed on this device.';
  }
  if (err.includes('permission')) {
    return 'Required Android permission was denied.';
  }
  if (perms && !perms.accessibility && ['whatsapp_message', 'youtube_play_or_search', 'screen_understand_or_act', 'camera_capture'].includes(log.action)) {
    return 'ARIA Accessibility Service is OFF — required to click buttons, type text, and verify UI.';
  }
  return log.error || 'Operation could not be verified on screen.';
}

export default function LogsScreen() {
  const [logs, setLogs] = useState([]);
  const [lastCrash, setLastCrash] = useState(null);
  const [apiUsage, setApiUsage] = useState(null);
  const [bgStatus, setBgStatus] = useState(null);
  const [perms, setPerms] = useState(null);
  const [filterFailedOnly, setFilterFailedOnly] = useState(false);
  const isFocused = useIsFocused();

  const refresh = useCallback(async () => {
    const [taskLogs, crashRaw, usage, bg, permReport] = await Promise.all([
      DeviceActionEngine.getTaskLogs(),
      AsyncStorage.getItem('aria_last_crash_v1'),
      GeminiService.getUsageStats(),
      NativeBackground.getStatus(),
      PermissionManager.getPermissionReport(),
    ]);
    setLogs(taskLogs);
    setApiUsage(usage);
    setBgStatus(bg);
    setPerms(permReport?.raw || null);
    if (crashRaw) {
      try {
        setLastCrash(JSON.parse(crashRaw));
      } catch {
        setLastCrash(null);
      }
    } else {
      setLastCrash(null);
    }
  }, []);

  useEffect(() => {
    if (isFocused) {
      refresh();
    }
  }, [isFocused, refresh]);

  const clearLogs = async () => {
    await Promise.all([
      AsyncStorage.removeItem('aria_task_execution_logs_v1'),
      AsyncStorage.removeItem('aria_last_crash_v1'),
    ]);
    await refresh();
  };

  const visibleLogs = filterFailedOnly
    ? logs.filter((l) => l.status !== 'Completed')
    : logs;
  const failedCount = logs.filter((l) => l.status !== 'Completed').length;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>ARIA Logs</Text>
          <Text style={styles.subtitle}>
            {logs.length} tasks • {failedCount} failed
          </Text>
        </View>
        <View style={styles.headerBtns}>
          <TouchableOpacity style={styles.refreshBtn} onPress={refresh}>
            <Text style={styles.refreshText}>Refresh</Text>
          </TouchableOpacity>
          {logs.length > 0 && (
            <TouchableOpacity style={styles.clearBtn} onPress={clearLogs}>
              <Text style={styles.clearText}>Clear</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={styles.filterRow}>
        <TouchableOpacity
          style={[styles.filterChip, !filterFailedOnly && styles.filterActive]}
          onPress={() => setFilterFailedOnly(false)}>
          <Text style={styles.filterText}>All ({logs.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, filterFailedOnly && styles.filterActive]}
          onPress={() => setFilterFailedOnly(true)}>
          <Text style={styles.filterText}>Failed Only ({failedCount})</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* System Health & Error Diagnostics */}
        {lastCrash && (
          <View style={styles.crashCard}>
            <Text style={styles.crashTitle}>
              App Crash / JS Exception ({lastCrash.isFatal ? 'FATAL' : 'NON-FATAL'})
            </Text>
            <Text style={styles.crashMsg}>{lastCrash.message}</Text>
            <Text style={styles.logTime}>{lastCrash.time}</Text>
          </View>
        )}

        {apiUsage?.lastError ? (
          <View style={styles.crashCard}>
            <Text style={styles.crashTitle}>Last Gemini API / Voice Error</Text>
            <Text style={styles.crashMsg}>{apiUsage.lastError}</Text>
          </View>
        ) : null}

        {bgStatus?.lastError ? (
          <View style={styles.crashCard}>
            <Text style={styles.crashTitle}>Background Service Error</Text>
            <Text style={styles.crashMsg}>{bgStatus.lastError}</Text>
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Task Execution &amp; Failure Reasons</Text>
        {visibleLogs.length === 0 ? (
          <Text style={styles.empty}>
            {filterFailedOnly ? 'No failed tasks recorded.' : 'No device tasks executed yet.'}
          </Text>
        ) : (
          visibleLogs.map((log) => {
            const isOk = log.status === 'Completed';
            return (
              <View
                key={log.taskId}
                style={[styles.logCard, !isOk && styles.logCardFailed]}>
                <View style={styles.logHeader}>
                  <Text style={styles.logAction}>{log.action}</Text>
                  <Text style={[styles.logStatus, isOk ? styles.ok : styles.err]}>
                    {log.status}
                  </Text>
                </View>

                {log.args && Object.keys(log.args).length > 0 && (
                  <Text style={styles.argsText}>
                    Input: {JSON.stringify(log.args)}
                  </Text>
                )}

                <Text style={styles.logDesc}>
                  Result: {log.verificationResult || 'No details'}
                </Text>

                {!isOk && (
                  <View style={styles.whyBox}>
                    <Text style={styles.whyTitle}>Why it failed:</Text>
                    <Text style={styles.whyText}>
                      {getFailureDiagnosis(log, perms)}
                    </Text>
                  </View>
                )}

                <Text style={styles.logTime}>
                  {log.startTime}
                  {log.completionTime ? ` → ${log.completionTime.slice(11, 19)}` : ''}
                </Text>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050914', paddingHorizontal: 16 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 10,
  },
  headerBtns: { flexDirection: 'row', gap: 8 },
  title: { color: '#F8FAFC', fontSize: 22, fontWeight: '800' },
  subtitle: { color: '#38BDF8', fontSize: 12.5, marginTop: 2 },
  refreshBtn: {
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  refreshText: { color: '#E2E8F0', fontSize: 12.5, fontWeight: '600' },
  clearBtn: {
    backgroundColor: 'rgba(127, 29, 29, 0.45)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.5)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  clearText: { color: '#FCA5A5', fontSize: 12.5, fontWeight: '700' },
  filterRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
  },
  filterActive: { backgroundColor: '#2563EB', borderColor: '#60A5FA' },
  filterText: { color: '#F1F5F9', fontSize: 12, fontWeight: '600' },
  scroll: { paddingBottom: 100 },
  crashCard: {
    backgroundColor: 'rgba(127, 29, 29, 0.35)',
    borderWidth: 1,
    borderColor: '#F87171',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  crashTitle: { color: '#FCA5A5', fontSize: 13, fontWeight: '700' },
  crashMsg: { color: '#FEE2E2', fontSize: 12.5, marginTop: 3 },
  sectionTitle: { color: '#E2E8F0', fontSize: 14, fontWeight: '700', marginBottom: 8 },
  empty: { color: '#64748B', fontSize: 13 },
  logCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 9,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.16)',
  },
  logCardFailed: {
    borderColor: 'rgba(248, 113, 113, 0.45)',
  },
  logHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  logAction: { color: '#F8FAFC', fontWeight: '700', fontSize: 13.5 },
  logStatus: { fontSize: 12, fontWeight: '700' },
  ok: { color: '#34D399' },
  err: { color: '#F87171' },
  argsText: { color: '#94A3B8', fontSize: 11.5, marginTop: 3 },
  logDesc: { color: '#CBD5E1', fontSize: 12.5, marginTop: 4 },
  whyBox: {
    backgroundColor: 'rgba(127, 29, 29, 0.32)',
    borderRadius: 8,
    padding: 8,
    marginTop: 6,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.4)',
  },
  whyTitle: { color: '#FCA5A5', fontSize: 11.5, fontWeight: '800' },
  whyText: { color: '#FEE2E2', fontSize: 12, marginTop: 2 },
  logTime: { color: '#64748B', fontSize: 11, marginTop: 5 },
});
