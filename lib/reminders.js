import { Platform } from 'react-native';

// Daily "did you forget?" reminders, using local notifications on the phone.
// How it works: for each button with a reminder time, we schedule one notification per day
// for the next few days. Today's is skipped once the button has been tapped today.
// The schedule is rebuilt whenever taps or reminders change, so it's always up to date.

let N = null;
if (Platform.OS === 'ios' || Platform.OS === 'android') {
  try {
    N = require('expo-notifications');
  } catch (e) {
    N = null;
  }
}

export const remindersReady = !!N;

export const REMINDER_TIMES = [
  { label: 'Off', value: null },
  { label: '8 AM', value: '08:00' },
  { label: '12 PM', value: '12:00' },
  { label: '6 PM', value: '18:00' },
  { label: '9 PM', value: '21:00' },
  { label: '10 PM', value: '22:00' },
];

export const reminderLabel = (value) => {
  const t = REMINDER_TIMES.find((x) => x.value === value);
  return t ? t.label : 'Off';
};

if (N) {
  try {
    N.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch (e) {}
}

let channelMade = false;

// Returns true if we're allowed to show notifications
export async function ensurePermission() {
  if (!N) return false;
  try {
    if (Platform.OS === 'android' && !channelMade) {
      await N.setNotificationChannelAsync('reminders', {
        name: 'Reminders',
        importance: N.AndroidImportance.DEFAULT,
      });
      channelMade = true;
    }
    const current = await N.getPermissionsAsync();
    if (current.granted) return true;
    const asked = await N.requestPermissionsAsync();
    return !!asked.granted;
  } catch (e) {
    return false;
  }
}

const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

// items: [{id, emoji, label}], logs: {id: [{ts}]}, reminders: {id: "21:00"}
export async function syncReminders(items, logs, reminders) {
  if (!N) return;
  try {
    // remove our old schedule
    const scheduled = await N.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((s) => String(s.identifier).indexOf('remind-') === 0)
        .map((s) => N.cancelScheduledNotificationAsync(s.identifier))
    );

    const active = items.filter((i) => reminders[i.id]);
    if (!active.length) return;

    const perm = await N.getPermissionsAsync();
    if (!perm.granted) return;

    // iPhone keeps at most 64 scheduled notifications per app
    const days = Math.max(1, Math.min(7, Math.floor(60 / active.length)));
    const now = new Date();
    const todayKey = dayKey(now);

    for (const item of active) {
      const [hh, mm] = reminders[item.id].split(':').map(Number);
      const last = logs[item.id] && logs[item.id][0];
      const doneToday = last && dayKey(new Date(last.ts)) === todayKey;

      for (let d = 0; d < days; d++) {
        const when = new Date(now);
        when.setDate(now.getDate() + d);
        when.setHours(hh, mm, 0, 0);
        if (when <= now) continue;
        if (d === 0 && doneToday) continue;

        await N.scheduleNotificationAsync({
          identifier: `remind-${item.id}-${dayKey(when)}`,
          content: {
            title: `${item.emoji} ${item.label}?`,
            body: "You haven't tapped this today. Did you do it?",
            sound: true,
          },
          trigger: Platform.OS === 'android'
            ? { type: N.SchedulableTriggerInputTypes.DATE, date: when, channelId: 'reminders' }
            : { type: N.SchedulableTriggerInputTypes.DATE, date: when },
        });
      }
    }
  } catch (e) {}
}
