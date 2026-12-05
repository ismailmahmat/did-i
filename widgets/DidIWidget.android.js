import { Button, Column, Row, Text } from '@expo/ui/jetpack-compose';
import { createWidget } from 'expo-widgets';

// Android version of the home screen widget.
// Same props as the iPhone widget: { items: [{ id, emoji, label, last }], pending: [] }

const DidIWidget = (props) => {
  'widget';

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

  const now = Date.now();
  const all = (props && props.items) || [];
  const items = all.slice(0, 4);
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
    <Column>
      <Text>Did I? {doneCount}/{items.length}</Text>
      {items.length === 0 && <Text>Open the app to add buttons</Text>}
      {rows.map((row, r) => (
        <Row key={'row' + r}>
          {row.map((it) => (
            <Button key={it.id} text={labelFor(it)} target={'tap-' + it.id} onPress={() => tapItem(it.id)} />
          ))}
        </Row>
      ))}
    </Column>
  );
};

export default createWidget('DidIWidget', DidIWidget, { items: [], pending: [] });
