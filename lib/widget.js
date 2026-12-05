import { Platform } from 'react-native';

// The widget only exists in a development/production build (not Expo Go, not web).
let HomeWidget = null;
let Widgets = null;
if (Platform.OS === 'ios' || Platform.OS === 'android') {
  try {
    HomeWidget = require('../widgets/DidIWidget').default;
    Widgets = require('expo-widgets');
  } catch (e) {
    HomeWidget = null;
    Widgets = null;
  }
}

// iOS: read taps made on the widget while the app was closed.
// Returns { pending: [{id, ts}], lasts: [{id, ts}] }
export async function readWidgetTaps() {
  const empty = { pending: [], lasts: [] };
  if (!HomeWidget || Platform.OS !== 'ios') return empty;
  try {
    const timeline = await Promise.resolve(HomeWidget.getTimeline());
    if (!timeline || !timeline.length) return empty;
    const pending = [];
    const lasts = [];
    timeline.forEach((entry) => {
      const p = entry && entry.props;
      if (!p) return;
      (p.pending || []).forEach((t) => t && t.ts && pending.push(t));
      (p.items || []).forEach((it) => it.last && lasts.push({ id: it.id, ts: it.last }));
    });
    return { pending, lasts };
  } catch (e) {
    return empty;
  }
}

// Send the first 4 buttons to the widget.
export function pushToWidget(items, logs) {
  if (!HomeWidget) return;
  try {
    const props = {
      items: items.slice(0, 4).map((i) => {
        const last = logs[i.id] && logs[i.id][0];
        return { id: i.id, emoji: i.emoji, label: i.label, last: last ? last.ts : 0, by: (last && last.by) || '' };
      }),
      pending: [],
    };
    if (Platform.OS === 'ios') {
      // second entry at midnight clears yesterday's ✅ marks by itself
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      HomeWidget.updateTimeline([
        { date: new Date(), props },
        { date: midnight, props },
      ]);
    } else {
      HomeWidget.updateSnapshot(props);
    }
  } catch (e) {}
}

// Android: hear widget taps while the app is running in the background.
// (iOS uses readWidgetTaps instead, which also works when the app was closed.)
export function onWidgetTap(callback) {
  if (Platform.OS !== 'android' || !Widgets || !Widgets.addUserInteractionListener) return () => {};
  try {
    const sub = Widgets.addUserInteractionListener((event) => {
      const target = event && event.target;
      if (!target || String(target).indexOf('tap-') !== 0) return;
      let ts = Number(event.timestamp) || Date.now();
      if (ts < 1e12) ts = ts * 1000; // seconds → milliseconds
      callback(String(target).slice(4), Math.round(ts));
    });
    return () => sub && sub.remove && sub.remove();
  } catch (e) {
    return () => {};
  }
}
