import { Button, HStack, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font } from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';
import { PlatformColor } from 'react-native';

// Props sent from the app:
// { items: [{ id, emoji, label, last }], pending: [{ id, ts }] }
// "pending" = taps made on the widget that the app hasn't synced yet.

const DidIWidget = (props, env) => {
  'widget';

  // helpers must live inside the widget function
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const fmt = (ts) => {
    const d = new Date(ts);
    let h = d.getHours();
    const m = d.getMinutes();
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  };
  const short = (s) => (s.length > 12 ? s.slice(0, 11) + '…' : s);

  const now = env && env.date ? env.date : Date.now();
  const all = (props && props.items) || [];
  const small = env && env.widgetFamily === 'systemSmall';
  const items = all.slice(0, small ? 2 : 4);
  const doneCount = items.filter((it) => it.last && sameDay(it.last, now)).length;

  const tapItem = (id) => {
    const ts = Date.now();
    return {
      items: all.map((x) => (x.id === id ? { ...x, last: ts } : x)),
      pending: [...((props && props.pending) || []), { id, ts }].slice(-50),
    };
  };

  const labelFor = (it) => {
    const done = it.last && sameDay(it.last, now);
    return it.emoji + ' ' + (done ? '✅ ' + fmt(it.last) : short(it.label));
  };

  const rows = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));

  return (
    <VStack modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget')]}>
      <Text modifiers={[font({ weight: 'bold', size: 15 })]}>
        Did I? {doneCount}/{items.length}
      </Text>
      {items.length === 0 && <Text>Open the app to add buttons</Text>}
      {small
        ? items.map((it) => (
            <Button key={it.id} label={labelFor(it)} target={'tap-' + it.id} onPress={() => tapItem(it.id)} />
          ))
        : rows.map((row, r) => (
            <HStack key={'row' + r}>
              {row.map((it) => (
                <Button key={it.id} label={labelFor(it)} target={'tap-' + it.id} onPress={() => tapItem(it.id)} />
              ))}
            </HStack>
          ))}
    </VStack>
  );
};

export default createWidget('DidIWidget', DidIWidget, { items: [], pending: [] });
