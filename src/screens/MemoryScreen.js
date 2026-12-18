import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MemoryService from '../services/MemoryService';

export default function MemoryScreen() {
  const [memories, setMemories] = useState([]);
  const [history, setHistory] = useState([]);
  const [newMemory, setNewMemory] = useState('');

  const load = useCallback(async () => {
    const [m, h] = await Promise.all([
      MemoryService.getMemories(),
      MemoryService.getConversationHistory(),
    ]);
    setMemories(m);
    setHistory(h.slice(-15).reverse());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async () => {
    if (!newMemory.trim()) return;
    await MemoryService.addMemory(newMemory.trim(), 'User');
    setNewMemory('');
    await load();
  };

  const handleDelete = async (id) => {
    await MemoryService.removeMemory(id);
    await load();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Text style={styles.title}>ARIA Memory</Text>
      <Text style={styles.subtitle}>User-approved facts & conversation context</Text>

      <View style={styles.addRow}>
        <TextInput
          style={styles.input}
          value={newMemory}
          onChangeText={setNewMemory}
          placeholder="Add a memory (e.g., My home is in Kolkata)"
          placeholderTextColor="#64748B"
        />
        <TouchableOpacity style={styles.addBtn} onPress={handleAdd}>
          <Text style={styles.addBtnText}>Save</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.sectionTitle}>Saved Memories ({memories.length})</Text>
        {memories.length === 0 ? (
          <Text style={styles.empty}>No saved memories yet.</Text>
        ) : (
          memories.map((m) => (
            <View key={m.id} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardText}>{m.content}</Text>
                <Text style={styles.meta}>{m.category}</Text>
              </View>
              <TouchableOpacity onPress={() => handleDelete(m.id)}>
                <Text style={styles.delText}>Delete</Text>
              </TouchableOpacity>
            </View>
          ))
        )}

        <View style={styles.histHeader}>
          <Text style={styles.sectionTitle}>Recent Context ({history.length})</Text>
          {history.length > 0 && (
            <TouchableOpacity
              onPress={async () => {
                await MemoryService.clearConversationHistory();
                await load();
              }}>
              <Text style={styles.delText}>Clear</Text>
            </TouchableOpacity>
          )}
        </View>
        {history.map((msg) => (
          <View key={msg.id} style={styles.msgCard}>
            <Text style={styles.msgRole}>{msg.role === 'user' ? 'You' : 'ARIA'}</Text>
            <Text style={styles.msgText}>{msg.text}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050914', paddingHorizontal: 16 },
  title: { color: '#F8FAFC', fontSize: 22, fontWeight: '800', marginTop: 10 },
  subtitle: { color: '#38BDF8', fontSize: 12.5, marginBottom: 14 },
  addRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  input: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    borderRadius: 12,
    color: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  addBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700' },
  scroll: { paddingBottom: 100 },
  sectionTitle: { color: '#E2E8F0', fontSize: 14, fontWeight: '700', marginVertical: 8 },
  empty: { color: '#64748B', fontSize: 13, marginBottom: 12 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.18)',
  },
  cardText: { color: '#F1F5F9', fontSize: 13.5 },
  meta: { color: '#38BDF8', fontSize: 11, marginTop: 3 },
  delText: { color: '#F87171', fontSize: 12.5, fontWeight: '600', paddingLeft: 10 },
  histHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  msgCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  msgRole: { color: '#38BDF8', fontSize: 11, fontWeight: '700' },
  msgText: { color: '#CBD5E1', fontSize: 13, marginTop: 2 },
});
