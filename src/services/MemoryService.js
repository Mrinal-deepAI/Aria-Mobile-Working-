import AsyncStorage from '@react-native-async-storage/async-storage';

const MEMORIES_KEY = 'aria_user_memories_v1';
const CONVERSATION_KEY = 'aria_conversation_history_v1';
const SESSIONS_KEY = 'aria_chat_sessions_v1';
const ACTIVE_SESSION_KEY = 'aria_active_session_id_v1';

class MemoryService {
  async getMemories() {
    try {
      const raw = await AsyncStorage.getItem(MEMORIES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  async addMemory(content, category = 'General') {
    const trimmed = (content || '').trim();
    if (!trimmed) return null;
    const memories = await this.getMemories();
    const item = {
      id: `mem_${Date.now()}`,
      content: trimmed,
      category,
      createdAt: new Date().toISOString(),
    };
    const updated = [item, ...memories].slice(0, 100);
    await AsyncStorage.setItem(MEMORIES_KEY, JSON.stringify(updated));
    return item;
  }

  async removeMemory(id) {
    const memories = await this.getMemories();
    const updated = memories.filter((m) => m.id !== id);
    await AsyncStorage.setItem(MEMORIES_KEY, JSON.stringify(updated));
    return updated;
  }

  async getChatSessions() {
    try {
      const raw = await AsyncStorage.getItem(SESSIONS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  async getActiveSessionId() {
    let id = await AsyncStorage.getItem(ACTIVE_SESSION_KEY);
    if (!id) {
      id = `chat_${Date.now()}`;
      await AsyncStorage.setItem(ACTIVE_SESSION_KEY, id);
    }
    return id;
  }

  async syncActiveSession(messages) {
    if (!messages || messages.length === 0) return;
    const activeId = await this.getActiveSessionId();
    const sessions = await this.getChatSessions();
    const firstUser = messages.find((m) => m.role === 'user');
    const title = (firstUser?.text || messages[0]?.text || 'ARIA Chat').slice(0, 48);
    const updatedSession = {
      id: activeId,
      title,
      updatedAt: new Date().toISOString(),
      messages: messages.slice(-60),
    };
    const others = sessions.filter((s) => s.id !== activeId);
    const nextSessions = [updatedSession, ...others].slice(0, 30);
    await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify(nextSessions));
  }

  async startNewChatSession() {
    const current = await this.getConversationHistory();
    if (current.length > 0) {
      await this.syncActiveSession(current);
    }
    const newId = `chat_${Date.now()}`;
    await AsyncStorage.setItem(ACTIVE_SESSION_KEY, newId);
    await AsyncStorage.removeItem(CONVERSATION_KEY);
    return { sessionId: newId, messages: [] };
  }

  async openChatSession(sessionId) {
    const current = await this.getConversationHistory();
    if (current.length > 0) {
      await this.syncActiveSession(current);
    }
    const sessions = await this.getChatSessions();
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return [];
    await AsyncStorage.setItem(ACTIVE_SESSION_KEY, target.id);
    await AsyncStorage.setItem(CONVERSATION_KEY, JSON.stringify(target.messages || []));
    return target.messages || [];
  }

  async deleteChatSession(sessionId) {
    const sessions = await this.getChatSessions();
    const next = sessions.filter((s) => s.id !== sessionId);
    await AsyncStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
    const activeId = await AsyncStorage.getItem(ACTIVE_SESSION_KEY);
    if (activeId === sessionId) {
      await AsyncStorage.removeItem(CONVERSATION_KEY);
      await AsyncStorage.setItem(ACTIVE_SESSION_KEY, `chat_${Date.now()}`);
    }
    return next;
  }

  async getConversationHistory() {
    try {
      const raw = await AsyncStorage.getItem(CONVERSATION_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  async appendMessage(role, text, meta = {}) {
    const history = await this.getConversationHistory();
    const entry = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role,
      text,
      timestamp: new Date().toISOString(),
      ...meta,
    };
    const updated = [...history, entry].slice(-60);
    await AsyncStorage.setItem(CONVERSATION_KEY, JSON.stringify(updated));
    await this.syncActiveSession(updated);
    return updated;
  }

  async clearConversationHistory() {
    const activeId = await AsyncStorage.getItem(ACTIVE_SESSION_KEY);
    if (activeId) {
      await this.deleteChatSession(activeId);
    } else {
      await AsyncStorage.removeItem(CONVERSATION_KEY);
    }
    return [];
  }
}

export default new MemoryService();
