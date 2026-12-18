import AsyncStorage from '@react-native-async-storage/async-storage';

const MEMORIES_KEY = 'aria_user_memories_v1';
const CONVERSATION_KEY = 'aria_conversation_history_v1';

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
    return updated;
  }

  async clearConversationHistory() {
    await AsyncStorage.removeItem(CONVERSATION_KEY);
    return [];
  }
}

export default new MemoryService();
