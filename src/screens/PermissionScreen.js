import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PermissionManager from '../services/PermissionManager';
import { NativePermissions } from '../native/AriaNative';

export default function PermissionScreen() {
  const [report, setReport] = useState({
    items: [],
    summary: { granted: 0, total: 15, permanentlyDenied: 0, manualPending: 0 },
  });

  const refresh = useCallback(async () => {
    const r = await PermissionManager.getPermissionReport();
    setReport(r);
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const handleAction = async (item) => {
    if (item.status === 'permanently_denied') {
      await NativePermissions.openAppDetailsSettings();
      return;
    }
    await PermissionManager.requestPermissionItem(item);
    await refresh();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Permissions</Text>
          <Text style={styles.subtitle}>
            {report.summary.granted} / {report.summary.total} Active •{' '}
            {report.summary.manualPending} Manual Pending
          </Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={refresh}>
          <Text style={styles.refreshText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {report.items.map((item) => (
          <View key={item.id} style={styles.card}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.purpose}>{item.purpose}</Text>
              <Text
                style={[
                  styles.status,
                  item.granted ? styles.ok : styles.warn,
                ]}>
                {item.status.replace(/_/g, ' ').toUpperCase()}
              </Text>
            </View>
            {!item.granted && item.type !== 'capability' && (
              <TouchableOpacity
                style={styles.btn}
                onPress={() => handleAction(item)}>
                <Text style={styles.btnText}>
                  {item.type === 'manual' || item.status === 'permanently_denied'
                    ? 'Settings'
                    : 'Allow'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ))}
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
    marginBottom: 12,
  },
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
  scroll: { paddingBottom: 100 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 9,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.18)',
  },
  cardTitle: { color: '#F1F5F9', fontSize: 14, fontWeight: '700' },
  purpose: { color: '#94A3B8', fontSize: 12, marginTop: 3 },
  status: { fontSize: 11, fontWeight: '700', marginTop: 5 },
  ok: { color: '#34D399' },
  warn: { color: '#FBBF24' },
  btn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 9,
  },
  btnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
});
