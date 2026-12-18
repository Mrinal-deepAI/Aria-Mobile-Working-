import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeDeviceControl } from '../native/AriaNative';

const FOLDERS = ['downloads', 'documents', 'pictures', 'app'];

export default function FileScreen() {
  const [folder, setFolder] = useState('downloads');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState(null);

  const loadFiles = useCallback(async (target) => {
    setError(null);
    try {
      const list = await NativeDeviceControl.listAccessibleFiles(target);
      setFiles(list);
    } catch (e) {
      setError(e.message || 'Could not list files. Check Media & File permission.');
      setFiles([]);
    }
  }, []);

  useEffect(() => {
    loadFiles(folder);
  }, [folder, loadFiles]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Text style={styles.title}>ARIA Files</Text>
      <Text style={styles.subtitle}>Accessible device directories</Text>

      <View style={styles.tabs}>
        {FOLDERS.map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.tab, folder === f && styles.tabActive]}
            onPress={() => setFolder(f)}>
            <Text style={[styles.tabText, folder === f && styles.tabTextActive]}>
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {error && <Text style={styles.err}>{error}</Text>}
        {files.length === 0 && !error ? (
          <Text style={styles.empty}>No accessible files found in {folder}.</Text>
        ) : (
          files.map((item, i) => (
            <View key={`${item.path}_${i}`} style={styles.card}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.meta}>
                {item.isDirectory ? 'Folder' : `${(item.size / 1024).toFixed(1)} KB`} •{' '}
                {item.path}
              </Text>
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
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
  },
  tabActive: { backgroundColor: '#2563EB', borderColor: '#60A5FA' },
  tabText: { color: '#94A3B8', fontSize: 12.5, fontWeight: '600' },
  tabTextActive: { color: '#FFFFFF' },
  scroll: { paddingBottom: 100 },
  err: { color: '#F87171', fontSize: 13, marginBottom: 10 },
  empty: { color: '#64748B', fontSize: 13 },
  card: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.16)',
  },
  name: { color: '#F1F5F9', fontSize: 14, fontWeight: '700' },
  meta: { color: '#94A3B8', fontSize: 11.5, marginTop: 3 },
});
