import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import MemoryService from '../services/MemoryService';
import VoiceEngine from '../services/VoiceEngine';

export default function ChatHistoryScreen() {
  const [messages, setMessages] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [showHistoryList, setShowHistoryList] = useState(false);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const isFocused = useIsFocused();
  const scrollRef = useRef(null);

  const loadAll = useCallback(async () => {
    const [list, allSessions, activeId] = await Promise.all([
      MemoryService.getConversationHistory(),
      MemoryService.getChatSessions(),
      MemoryService.getActiveSessionId(),
    ]);
    setMessages(list);
    setSessions(allSessions);
    setActiveSessionId(activeId);
  }, []);

  useEffect(() => {
    if (isFocused) {
      loadAll();
    }
    const unsub = VoiceEngine.subscribe((evt) => {
      if (evt.type === 'message' || evt.type === 'error') {
        loadAll();
      }
    });
    return () => unsub();
  }, [isFocused, loadAll]);

  const handleSend = async () => {
    const cmd = inputText.trim();
    if (!cmd || sending) return;
    setInputText('');
    setSending(true);
    try {
      await VoiceEngine.processTextCommand(cmd, { speakReply: true });
    } finally {
      setSending(false);
      await loadAll();
    }
  };

  const handleNewChat = async () => {
    await MemoryService.startNewChatSession();
    setShowHistoryList(false);
    await loadAll();
  };

  const handleOpenSession = async (sessionId) => {
    await MemoryService.openChatSession(sessionId);
    setShowHistoryList(false);
    await loadAll();
  };

  const handleDeleteSession = async (sessionId) => {
    await MemoryService.deleteChatSession(sessionId);
    await loadAll();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>ARIA Chat</Text>
          <Text style={styles.subtitle}>
            {sessions.length} saved {sessions.length === 1 ? 'chat' : 'chats'} •{' '}
            {messages.length} msgs
          </Text>
        </View>
        <View style={styles.headerBtns}>
          <TouchableOpacity
            style={[styles.histBtn, showHistoryList && styles.histBtnActive]}
            onPress={() => setShowHistoryList((prev) => !prev)}>
            <Text style={styles.histBtnText}>
              {showHistoryList ? 'Close History' : 'History'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.newBtn} onPress={handleNewChat}>
            <Text style={styles.newBtnText}>+ New</Text>
          </TouchableOpacity>
        </View>
      </View>

      {showHistoryList ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.sectionTitle}>Previous Chats (Tap to Open &amp; Continue)</Text>
          {sessions.length === 0 ? (
            <Text style={styles.empty}>No saved chat sessions yet.</Text>
          ) : (
            sessions.map((s) => {
              const isActive = s.id === activeSessionId;
              return (
                <View
                  key={s.id}
                  style={[styles.sessionCard, isActive && styles.sessionCardActive]}>
                  <TouchableOpacity
                    style={{ flex: 1 }}
                    onPress={() => handleOpenSession(s.id)}>
                    <Text style={styles.sessionTitle} numberOfLines={1}>
                      {s.title || 'ARIA Chat'}
                    </Text>
                    <Text style={styles.sessionMeta}>
                      {(s.messages || []).length} messages •{' '}
                      {s.updatedAt
                        ? new Date(s.updatedAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : ''}
                      {isActive ? ' • Active' : ''}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleDeleteSession(s.id)}>
                    <Text style={styles.delText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              );
            })
          )}
        </ScrollView>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={scrollRef}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
            contentContainerStyle={styles.scroll}>
            {messages.length === 0 ? (
              <Text style={styles.empty}>
                Start a new chat or tap History above to continue an old chat!
              </Text>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <View
                    key={msg.id}
                    style={[styles.msgCard, isUser ? styles.userCard : styles.ariaCard]}>
                    <View style={styles.msgMeta}>
                      <Text style={[styles.role, isUser ? styles.userRole : styles.ariaRole]}>
                        {isUser ? 'You' : 'ARIA'}
                      </Text>
                      {msg.timestamp ? (
                        <Text style={styles.time}>
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={styles.msgText}>{msg.text}</Text>
                  </View>
                );
              })
            )}
          </ScrollView>

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={inputText}
              onChangeText={setInputText}
              placeholder="Continue this chat with ARIA..."
              placeholderTextColor="#64748B"
              onSubmitEditing={handleSend}
              returnKeyType="send"
            />
            <TouchableOpacity
              style={[styles.sendBtn, sending && styles.sendBtnDisabled]}
              onPress={handleSend}
              disabled={sending}>
              <Text style={styles.sendText}>{sending ? '...' : 'Send'}</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#050914', paddingHorizontal: 16 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 10,
  },
  headerBtns: { flexDirection: 'row', gap: 8 },
  title: { color: '#F8FAFC', fontSize: 22, fontWeight: '800' },
  subtitle: { color: '#38BDF8', fontSize: 12, marginTop: 2 },
  histBtn: {
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  histBtnActive: { backgroundColor: '#1D4ED8', borderColor: '#60A5FA' },
  histBtnText: { color: '#E2E8F0', fontSize: 12, fontWeight: '700' },
  newBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  newBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  sectionTitle: { color: '#E2E8F0', fontSize: 13.5, fontWeight: '700', marginBottom: 8 },
  sessionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  sessionCardActive: {
    borderColor: '#38BDF8',
    backgroundColor: 'rgba(30, 58, 138, 0.35)',
  },
  sessionTitle: { color: '#F8FAFC', fontSize: 14, fontWeight: '700' },
  sessionMeta: { color: '#94A3B8', fontSize: 11.5, marginTop: 3 },
  delText: { color: '#F87171', fontSize: 12, fontWeight: '700', paddingLeft: 10 },
  scroll: { paddingBottom: 16 },
  empty: { color: '#64748B', fontSize: 13.5, marginTop: 24, textAlign: 'center' },
  msgCard: {
    borderRadius: 14,
    padding: 12,
    marginBottom: 9,
    borderWidth: 1,
  },
  userCard: {
    backgroundColor: 'rgba(30, 58, 138, 0.35)',
    borderColor: 'rgba(96, 165, 250, 0.35)',
  },
  ariaCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderColor: 'rgba(56, 189, 248, 0.22)',
  },
  msgMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  role: { fontSize: 11.5, fontWeight: '800' },
  userRole: { color: '#93C5FD' },
  ariaRole: { color: '#38BDF8' },
  time: { color: '#64748B', fontSize: 11 },
  msgText: { color: '#F1F5F9', fontSize: 13.5, lineHeight: 19 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 86,
    paddingTop: 6,
  },
  input: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 14,
    color: '#F8FAFC',
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 13.5,
  },
  sendBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 14,
  },
  sendBtnDisabled: { opacity: 0.6 },
  sendText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
});
