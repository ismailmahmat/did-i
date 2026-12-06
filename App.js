import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Modal, TextInput,
  ScrollView, Animated, StatusBar, Platform, AppState, KeyboardAvoidingView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { supabase, supabaseReady, ensureSignedIn } from './lib/supabase';
import { readWidgetTaps, pushToWidget, onWidgetTap } from './lib/widget';
import FamilySheet from './components/FamilySheet';
import Paywall from './components/Paywall';
import { usePro, FREE_BUTTON_LIMIT } from './lib/pro';
import { REMINDER_TIMES, reminderLabel, ensurePermission, syncReminders, remindersReady } from './lib/reminders';

const STORAGE_KEY = 'didi:v1';      // your own buttons on this phone
const FAMILY_KEY = 'didi:family';   // which family this phone is in
const REMINDERS_KEY = 'didi:reminders'; // reminder times, per phone
const MAX_LOGS = 50;

const DEFAULT_ITEMS = [
  { id: 'door', emoji: '🔒', label: 'Locked the door' },
  { id: 'meds', emoji: '💊', label: 'Took my meds' },
  { id: 'dog', emoji: '🐶', label: 'Fed the dog' },
];

const EMOJIS = ['🔒', '💊', '🐶', '🐱', '🔥', '💡', '🪟', '🚗', '🔌', '💧', '🌱', '🗑️', '👶', '🧺', '📦', '⭐'];

// ---------- time helpers ----------
const isToday = (ts) => new Date(ts).toDateString() === new Date().toDateString();
const isYesterday = (ts) => {
  const y = new Date();
  y.setDate(y.getDate() - 1);
  return new Date(ts).toDateString() === y.toDateString();
};
const timeOf = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const ago = (ts) => {
  const min = Math.floor((Date.now() - ts) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  return `${Math.floor(min / 60)} hr ago`;
};
const describe = (ts) => {
  if (!ts) return 'Never';
  if (isToday(ts)) return `Today ${timeOf(ts)}`;
  if (isYesterday(ts)) return `Yesterday ${timeOf(ts)}`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + timeOf(ts);
};
const buzz = (style) => {
  if (Platform.OS !== 'web') Haptics.impactAsync(style).catch(() => {});
};

// ---------- log helpers ----------
// logs = { [itemId]: [{ ts, by?, rowId? }, ...newest first] }
function normalizeLogs(raw) {
  const out = {};
  Object.keys(raw || {}).forEach((id) => {
    out[id] = (raw[id] || []).map((e) => (typeof e === 'number' ? { ts: e } : e)).filter((e) => e && e.ts);
  });
  return out;
}
function addEntry(logs, id, entry) {
  const arr = logs[id] || [];
  if (arr.some((e) => Math.abs(e.ts - entry.ts) < 1000)) return logs;
  return { ...logs, [id]: [entry, ...arr].sort((a, b) => b.ts - a.ts).slice(0, MAX_LOGS) };
}
function removeEntry(logs, id, ts) {
  return { ...logs, [id]: (logs[id] || []).filter((e) => e.ts !== ts) };
}

// ---------- card ----------
function Card({ item, last, onPress, onLongPress }) {
  const flash = useRef(new Animated.Value(0)).current;
  const done = last && isToday(last.ts);

  const press = () => {
    flash.setValue(1);
    Animated.timing(flash, { toValue: 0, duration: 700, useNativeDriver: false }).start();
    onPress();
  };

  const bg = flash.interpolate({
    inputRange: [0, 1],
    outputRange: [done ? '#E7F8EE' : '#FFFFFF', '#9BE7B8'],
  });

  return (
    <TouchableOpacity style={styles.cardWrap} onPress={press} onLongPress={onLongPress} activeOpacity={0.85}>
      <Animated.View style={[styles.card, { backgroundColor: bg }, done && styles.cardDone]}>
        <Text style={styles.emoji}>{item.emoji}</Text>
        <Text style={styles.label} numberOfLines={2}>{item.label}</Text>
        <Text style={[styles.status, done ? styles.statusDone : styles.statusNot]}>
          {done ? `✅ ${timeOf(last.ts)}` : last ? describe(last.ts) : 'Not yet'}
        </Text>
        {done && (
          <Text style={styles.ago} numberOfLines={1}>
            {last.by ? `${last.by} · ` : ''}{ago(last.ts)}
          </Text>
        )}
      </Animated.View>
    </TouchableOpacity>
  );
}

// ---------- app ----------
export default function App() {
  const [items, setItems] = useState(DEFAULT_ITEMS);
  const [logs, setLogs] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [family, setFamily] = useState(null); // { id, code, name, myName }
  const [members, setMembers] = useState([]);
  const [, setTick] = useState(0);

  const [toast, setToast] = useState(null); // { text, undo?: { itemId, ts } }
  const toastTimer = useRef(null);

  const [detail, setDetail] = useState(null);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newEmoji, setNewEmoji] = useState('⭐');
  const [familyOpen, setFamilyOpen] = useState(false);
  const [paywall, setPaywall] = useState(null); // null | 'buttons' | 'family' | 'reminders' | 'upgrade'
  const isPro = usePro();
  const [reminders, setReminders] = useState({}); // { itemId: "21:00" }
  const [remindersLoaded, setRemindersLoaded] = useState(false);

  // refs so async code always sees the latest values
  const familyRef = useRef(family);
  familyRef.current = family;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const logsRef = useRef(logs);
  logsRef.current = logs;

  const showToast = (text, undo) => {
    setToast({ text, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  };

  // ===== solo mode (data only on this phone) =====
  const loadSolo = async (widgetTaps) => {
    let its = DEFAULT_ITEMS;
    let lg = {};
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const data = raw ? JSON.parse(raw) : {};
      if (data.items) its = data.items;
      lg = normalizeLogs(data.logs);
    } catch (e) {}
    const taps = widgetTaps ? [...widgetTaps.pending, ...widgetTaps.lasts] : [];
    taps.forEach((t) => {
      if (its.some((i) => i.id === t.id)) lg = addEntry(lg, t.id, { ts: t.ts });
    });
    setItems(its);
    setLogs(lg);
    setMembers([]);
  };

  // ===== family mode (data shared online) =====
  const loadFamily = async (fam) => {
    const since = new Date(Date.now() - 14 * 864e5).toISOString();
    const [it, lg, mem] = await Promise.all([
      supabase.from('items').select('id, emoji, label, position').eq('household_id', fam.id).order('position'),
      supabase.from('logs').select('id, item_id, member_name, ts').eq('household_id', fam.id)
        .gte('ts', since).order('ts', { ascending: false }).limit(1000),
      supabase.from('members').select('user_id, name').eq('household_id', fam.id),
    ]);
    if (it.error) throw it.error;
    if (lg.error) throw lg.error;
    const grouped = {};
    (lg.data || []).forEach((r) => {
      if (!grouped[r.item_id]) grouped[r.item_id] = [];
      if (grouped[r.item_id].length < MAX_LOGS) {
        grouped[r.item_id].push({ ts: new Date(r.ts).getTime(), by: r.member_name, rowId: r.id });
      }
    });
    const its = (it.data || []).map(({ id, emoji, label }) => ({ id, emoji, label }));
    setItems(its);
    setLogs(grouped);
    setMembers(mem.data || []);
    return { items: its, logs: grouped };
  };

  // send widget taps (made while the app was closed) to the family
  const uploadWidgetTaps = async (fam, pending, current) => {
    const rows = pending
      .filter((t) => current.items.some((i) => i.id === t.id))
      .filter((t) => !(current.logs[t.id] || []).some((e) => Math.abs(e.ts - t.ts) < 1000))
      .map((t) => ({ household_id: fam.id, item_id: t.id, member_name: fam.myName, ts: new Date(t.ts).toISOString() }));
    if (!rows.length) return;
    const { error } = await supabase.from('logs').insert(rows);
    if (!error) await loadFamily(fam);
  };

  const openFamily = async (fam, widgetTaps) => {
    await ensureSignedIn();
    const current = await loadFamily(fam);
    if (widgetTaps) await uploadWidgetTaps(fam, widgetTaps.pending, current);
  };

  // ----- start up -----
  useEffect(() => {
    (async () => {
      const widgetTaps = await readWidgetTaps(); // read BEFORE anything updates the widget
      let fam = null;
      try {
        const raw = await AsyncStorage.getItem(FAMILY_KEY);
        fam = raw ? JSON.parse(raw) : null;
      } catch (e) {}

      if (fam && supabaseReady) {
        setFamily(fam);
        try {
          await openFamily(fam, widgetTaps);
        } catch (e) {
          showToast("Can't reach the family right now. Check your internet.");
        }
      } else {
        await loadSolo(widgetTaps);
      }
      setLoaded(true);
    })();
  }, []);

  // ----- coming back to the app: pick up widget taps + fresh family data -----
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return;
      const widgetTaps = await readWidgetTaps();
      const fam = familyRef.current;
      if (fam) {
        try {
          await openFamily(fam, widgetTaps);
        } catch (e) {}
      } else {
        const taps = [...widgetTaps.pending, ...widgetTaps.lasts];
        if (taps.length) {
          setLogs((prev) => {
            let next = prev;
            taps.forEach((t) => {
              if (itemsRef.current.some((i) => i.id === t.id)) next = addEntry(next, t.id, { ts: t.ts });
            });
            return next;
          });
        }
      }
    });
    return () => sub.remove();
  }, []);

  // ----- live updates from the family -----
  useEffect(() => {
    if (!family || !supabase) return;
    let timer = null;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const fam = familyRef.current;
        if (fam) loadFamily(fam).catch(() => {});
      }, 400);
    };
    const channel = supabase
      .channel('family-' + family.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'logs', filter: `household_id=eq.${family.id}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `household_id=eq.${family.id}` }, refresh)
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [family && family.id]);

  // ----- save (solo only) + update the widget -----
  useEffect(() => {
    if (!loaded) return;
    if (!family) {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ items, logs })).catch(() => {});
    }
    pushToWidget(items, logs);
  }, [items, logs, loaded, family]);

  // ----- reminders: load, save, and keep the notification schedule up to date -----
  useEffect(() => {
    AsyncStorage.getItem(REMINDERS_KEY)
      .then((raw) => raw && setReminders(JSON.parse(raw)))
      .catch(() => {})
      .finally(() => setRemindersLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded || !remindersLoaded) return undefined;
    AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(reminders)).catch(() => {});
    const t = setTimeout(() => syncReminders(items, logs, isPro ? reminders : {}), 800);
    return () => clearTimeout(t);
  }, [items, logs, reminders, loaded, remindersLoaded, isPro]);

  const chooseReminder = async (itemId, value) => {
    if (value && !isPro) {
      setDetail(null);
      setTimeout(() => setPaywall('reminders'), 400);
      return;
    }
    if (value) {
      const ok = await ensurePermission();
      if (!ok) {
        showToast('Turn on notifications for Did I? in your phone Settings.');
        return;
      }
    }
    setReminders((prev) => {
      const next = { ...prev };
      if (value) next[itemId] = value;
      else delete next[itemId];
      return next;
    });
    buzz(Haptics.ImpactFeedbackStyle.Light);
  };

  // refresh "x min ago"
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  // ===== taps =====
  const recordTap = async (itemId, ts) => {
    const fam = familyRef.current;
    setLogs((prev) => addEntry(prev, itemId, { ts, by: fam ? fam.myName : undefined }));
    if (!fam) return true;
    const { data, error } = await supabase
      .from('logs')
      .insert({ household_id: fam.id, item_id: itemId, member_name: fam.myName, ts: new Date(ts).toISOString() })
      .select('id')
      .single();
    if (error) {
      setLogs((prev) => removeEntry(prev, itemId, ts));
      return false;
    }
    setLogs((prev) => ({
      ...prev,
      [itemId]: (prev[itemId] || []).map((e) => (e.ts === ts && !e.rowId ? { ...e, rowId: data.id } : e)),
    }));
    return true;
  };

  // Android widget taps while the app is running
  const recordTapRef = useRef(recordTap);
  recordTapRef.current = recordTap;
  useEffect(() => onWidgetTap((id, ts) => {
    if (itemsRef.current.some((i) => i.id === id)) recordTapRef.current(id, ts);
  }), []);

  const logNow = async (itemId) => {
    const ts = Date.now();
    buzz(Haptics.ImpactFeedbackStyle.Medium);
    const item = items.find((i) => i.id === itemId);
    showToast(`${item ? item.emoji : ''} Saved at ${timeOf(ts)}`, { itemId, ts });
    const ok = await recordTap(itemId, ts);
    if (!ok) showToast("Couldn't save. Check your internet and try again.");
  };

  const undoLast = async () => {
    if (!toast || !toast.undo) return;
    const { itemId, ts } = toast.undo;
    setToast(null);
    buzz(Haptics.ImpactFeedbackStyle.Light);
    setLogs((prev) => removeEntry(prev, itemId, ts));
    const fam = familyRef.current;
    if (fam) {
      await supabase.from('logs').delete()
        .eq('household_id', fam.id).eq('item_id', itemId).eq('ts', new Date(ts).toISOString());
    }
  };

  // ===== buttons =====
  // Free: up to FREE_BUTTON_LIMIT buttons. In a family, the family's creator already has Pro.
  const atFreeLimit = !family && !isPro && items.length >= FREE_BUTTON_LIMIT;
  const openAdd = () => (atFreeLimit ? setPaywall('buttons') : setAdding(true));

  const addItem = async () => {
    const label = newLabel.trim();
    if (!label) return;
    const emoji = newEmoji;
    setNewLabel('');
    setNewEmoji('⭐');
    setAdding(false);
    const fam = familyRef.current;
    if (fam) {
      const { error } = await supabase.from('items')
        .insert({ household_id: fam.id, emoji, label, position: itemsRef.current.length });
      if (error) showToast("Couldn't add the button. Check your internet.");
      else loadFamily(fam).catch(() => {});
    } else {
      setItems((prev) => [...prev, { id: String(Date.now()), emoji, label }]);
    }
  };

  const deleteItem = async (id) => {
    setDetail(null);
    setItems((prev) => prev.filter((i) => i.id !== id));
    setLogs((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    const fam = familyRef.current;
    if (fam) {
      const { error } = await supabase.from('items').delete().eq('id', id);
      if (error) showToast("Couldn't delete. Check your internet.");
      loadFamily(fam).catch(() => {});
    }
  };

  // ===== family actions =====
  const enterFamily = async (household, myName) => {
    const fam = { id: household.id, code: household.code, name: household.name, myName };
    await AsyncStorage.setItem(FAMILY_KEY, JSON.stringify(fam));
    setFamily(fam);
    await loadFamily(fam);
  };

  const createFamily = async (myName, familyName) => {
    if (!isPro) throw new Error('Creating a family needs Did I? Pro.');
    await ensureSignedIn();
    const { data, error } = await supabase.rpc('create_household', {
      p_name: familyName,
      p_member: myName,
      p_items: itemsRef.current.map(({ emoji, label }) => ({ emoji, label })),
    });
    if (error) throw error;
    await enterFamily(data, myName);
  };

  const joinFamily = async (code, myName) => {
    await ensureSignedIn();
    const { data, error } = await supabase.rpc('join_household', { p_code: code, p_member: myName });
    if (error) throw error;
    await enterFamily(data, myName);
  };

  const leaveFamily = async () => {
    const fam = familyRef.current;
    if (!fam) return;
    const user = await ensureSignedIn();
    const { error } = await supabase.from('members').delete().eq('household_id', fam.id).eq('user_id', user.id);
    if (error) throw error;
    await AsyncStorage.removeItem(FAMILY_KEY);
    await loadSolo(null); // load your own buttons first…
    setFamily(null);      // …then switch, so family data never overwrites them
    setFamilyOpen(false);
  };

  // ===== screen =====
  const doneToday = items.filter((i) => logs[i.id] && logs[i.id][0] && isToday(logs[i.id][0].ts)).length;
  const today = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Did I?</Text>
            <Text style={styles.date}>{family ? `${family.name} · ${today}` : today}</Text>
          </View>
          <TouchableOpacity style={[styles.familyBtn, family && styles.familyBtnOn]} onPress={() => setFamilyOpen(true)}>
            <Text style={styles.familyBtnText}>👨‍👩‍👧</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.progressRow}>
          <View style={styles.progressBar}>
            <View style={[styles.progressFill, { width: `${items.length ? (doneToday / items.length) * 100 : 0}%` }]} />
          </View>
          <Text style={styles.progressText}>{doneToday}/{items.length} today</Text>
        </View>

        <View style={styles.grid}>
          {items.map((item) => (
            <Card
              key={item.id}
              item={item}
              last={logs[item.id] && logs[item.id][0]}
              onPress={() => logNow(item.id)}
              onLongPress={() => { buzz(Haptics.ImpactFeedbackStyle.Light); setDetail(item); }}
            />
          ))}
          <TouchableOpacity style={styles.cardWrap} onPress={openAdd}>
            <View style={[styles.card, styles.addCard]}>
              <Text style={styles.addPlus}>＋</Text>
              <Text style={styles.addText}>Add</Text>
              {atFreeLimit && <Text style={styles.proTag}>PRO</Text>}
            </View>
          </TouchableOpacity>
        </View>

        <Text style={styles.hint}>Tap when you do it · Hold to see history</Text>
        {!isPro && !family && (
          <TouchableOpacity style={styles.goPro} onPress={() => setPaywall('upgrade')}>
            <Text style={styles.goProText}>Unlock Did I? Pro</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* toast */}
      {toast && (
        <View style={styles.toast}>
          <Text style={styles.toastText} numberOfLines={2}>{toast.text}</Text>
          {toast.undo && (
            <TouchableOpacity onPress={undoLast}>
              <Text style={styles.toastUndo}>UNDO</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* history */}
      <Modal visible={!!detail} transparent animationType="slide" onRequestClose={() => setDetail(null)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            {detail && (
              <>
                <Text style={styles.sheetTitle}>{detail.emoji} {detail.label}</Text>
                <ScrollView style={{ maxHeight: 320 }}>
                  {(logs[detail.id] || []).length === 0 && <Text style={styles.empty}>No history yet.</Text>}
                  {(logs[detail.id] || []).slice(0, 20).map((e) => (
                    <Text key={e.rowId || e.ts} style={styles.historyRow}>
                      • {describe(e.ts)}{e.by ? ` — ${e.by}` : ''}
                    </Text>
                  ))}
                </ScrollView>
                {remindersReady && (
                  <View style={styles.reminderBox}>
                    <Text style={styles.reminderTitle}>
                      Remind me if I forget{!isPro ? '  ' : ''}{!isPro && <Text style={styles.proTagInline}> PRO </Text>}
                    </Text>
                    <View style={styles.chips}>
                      {REMINDER_TIMES.map((t) => {
                        const on = (reminders[detail.id] || null) === t.value;
                        return (
                          <TouchableOpacity
                            key={t.label}
                            style={[styles.chip, on && styles.chipOn]}
                            onPress={() => chooseReminder(detail.id, t.value)}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: on }}
                          >
                            <Text style={[styles.chipText, on && styles.chipTextOn]}>{t.label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {!!reminders[detail.id] && (
                      <Text style={styles.reminderNote}>
                        Every day at {reminderLabel(reminders[detail.id])}, only if it's not tapped yet.
                      </Text>
                    )}
                  </View>
                )}
                <TouchableOpacity style={styles.deleteBtn} onPress={() => deleteItem(detail.id)}>
                  <Text style={styles.deleteText}>Delete this button{family ? ' for everyone' : ''}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.closeBtn} onPress={() => setDetail(null)}>
                  <Text style={styles.closeText}>Close</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* add button */}
      <Modal visible={adding} transparent animationType="slide" onRequestClose={() => setAdding(false)}>
        <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheet}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
            <Text style={styles.sheetTitle}>New button</Text>
            <View style={styles.emojiGrid}>
              {EMOJIS.map((e) => (
                <TouchableOpacity key={e} onPress={() => setNewEmoji(e)} style={[styles.emojiPick, newEmoji === e && styles.emojiPicked]}>
                  <Text style={{ fontSize: 26 }}>{e}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={styles.input}
              placeholder="e.g. Turned off the iron"
              value={newLabel}
              onChangeText={setNewLabel}
              maxLength={30}
              returnKeyType="done"
              onSubmitEditing={addItem}
            />
            <TouchableOpacity style={[styles.saveBtn, !newLabel.trim() && { opacity: 0.4 }]} onPress={addItem}>
              <Text style={styles.saveText}>Add {newEmoji}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.closeBtn} onPress={() => setAdding(false)}>
              <Text style={styles.closeText}>Cancel</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <FamilySheet
        visible={familyOpen}
        onClose={() => setFamilyOpen(false)}
        ready={supabaseReady}
        family={family}
        members={members}
        onCreate={createFamily}
        onJoin={joinFamily}
        onLeave={leaveFamily}
        isPro={isPro}
        onNeedPro={() => {
          setFamilyOpen(false);
          setTimeout(() => setPaywall('family'), 400); // let the first sheet close first
        }}
      />

      <Paywall
        visible={!!paywall}
        reason={paywall}
        onClose={(bought) => {
          const why = paywall;
          setPaywall(null);
          if (bought) {
            showToast('🎉 Welcome to Pro!');
            if (why === 'buttons') setTimeout(() => setAdding(true), 400);
            if (why === 'family') setTimeout(() => setFamilyOpen(true), 400);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F5F7' },
  scroll: { paddingTop: Platform.OS === 'ios' ? 70 : 50, paddingHorizontal: 18, paddingBottom: 120 },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 38, fontWeight: '800', color: '#14161A' },
  date: { fontSize: 16, color: '#6B7280', marginTop: 2 },
  familyBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#E2E5EA' },
  familyBtnOn: { borderColor: '#22C55E', backgroundColor: '#E7F8EE' },
  familyBtnText: { fontSize: 24 },
  progressRow: { flexDirection: 'row', alignItems: 'center', marginTop: 16, marginBottom: 18 },
  progressBar: { flex: 1, height: 8, borderRadius: 4, backgroundColor: '#E2E5EA', overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: '#22C55E' },
  progressText: { marginLeft: 10, color: '#374151', fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  cardWrap: { width: '50%', padding: 6 },
  card: {
    borderRadius: 22, padding: 16, minHeight: 160, justifyContent: 'center', alignItems: 'center',
    backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: 'transparent',
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2,
  },
  cardDone: { borderColor: '#22C55E' },
  emoji: { fontSize: 46 },
  label: { fontSize: 16, fontWeight: '700', color: '#14161A', textAlign: 'center', marginTop: 8 },
  status: { fontSize: 14, marginTop: 8, fontWeight: '600' },
  statusDone: { color: '#15803D' },
  statusNot: { color: '#9CA3AF' },
  ago: { fontSize: 12, color: '#4B5563', marginTop: 2 },
  addCard: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: '#C4C9D2', shadowOpacity: 0, elevation: 0 },
  addPlus: { fontSize: 40, color: '#9CA3AF' },
  addText: { fontSize: 16, color: '#6B7280', fontWeight: '600' },
  hint: { textAlign: 'center', color: '#9CA3AF', marginTop: 20 },
  proTag: { marginTop: 6, backgroundColor: '#14161A', color: '#4ADE80', fontWeight: '900', fontSize: 11, letterSpacing: 1, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
  reminderBox: { marginTop: 16, padding: 14, borderRadius: 16, backgroundColor: '#F4F5F7' },
  reminderTitle: { fontSize: 15, fontWeight: '700', color: '#14161A', marginBottom: 10 },
  proTagInline: { color: '#15803D', fontWeight: '900', fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#E2E5EA', justifyContent: 'center' },
  chipOn: { backgroundColor: '#22C55E', borderColor: '#22C55E' },
  chipText: { fontSize: 15, fontWeight: '600', color: '#374151' },
  chipTextOn: { color: '#FFFFFF' },
  reminderNote: { fontSize: 13, color: '#4B5563', marginTop: 10 },
  goPro: { alignSelf: 'center', marginTop: 16, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 999, backgroundColor: '#14161A' },
  goProText: { color: '#4ADE80', fontWeight: '800', fontSize: 15 },
  toast: {
    position: 'absolute', left: 18, right: 18, bottom: 40, backgroundColor: '#14161A', borderRadius: 16,
    paddingVertical: 14, paddingHorizontal: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  toastText: { color: '#FFF', fontSize: 16, flex: 1, marginRight: 10 },
  toastUndo: { color: '#4ADE80', fontWeight: '800', fontSize: 16 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 22, paddingBottom: 40 },
  sheetScroll: { flexGrow: 0, maxHeight: '90%' },
  sheetTitle: { fontSize: 22, fontWeight: '800', marginBottom: 14, color: '#14161A' },
  empty: { color: '#9CA3AF', fontSize: 16 },
  historyRow: { fontSize: 16, paddingVertical: 6, color: '#374151' },
  deleteBtn: { marginTop: 18, padding: 14, borderRadius: 14, backgroundColor: '#FEE2E2', alignItems: 'center' },
  deleteText: { color: '#B91C1C', fontWeight: '700', fontSize: 16 },
  closeBtn: { marginTop: 10, padding: 14, alignItems: 'center' },
  closeText: { color: '#6B7280', fontSize: 16, fontWeight: '600' },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 14 },
  emojiPick: { width: '12.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  emojiPicked: { backgroundColor: '#DCFCE7' },
  input: { borderWidth: 1.5, borderColor: '#E2E5EA', borderRadius: 14, padding: 14, fontSize: 17 },
  saveBtn: { marginTop: 14, padding: 16, borderRadius: 14, backgroundColor: '#22C55E', alignItems: 'center' },
  saveText: { color: '#FFF', fontWeight: '800', fontSize: 17 },
});
