import React, { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, ActivityIndicator, Linking, Platform,
} from 'react-native';
import { getPlans, buy, restore, proReady, FREE_BUTTON_LIMIT } from '../lib/pro';

// Change these to your own pages before publishing (see README.md)
const PRIVACY_URL = 'https://ismailmahmat.github.io/did-i/privacy';
const TERMS_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

const REASONS = {
  buttons: `Free includes ${FREE_BUTTON_LIMIT} buttons. Go Pro for as many as you like.`,
  family: 'Family sharing is part of Pro. Anyone you invite can join for free.',
  reminders: 'Get a nudge at the time you choose, only on days you forget.',
  upgrade: 'Get everything Did I? can do.',
};

export default function Paywall({ visible, reason, onClose }) {
  const [plans, setPlans] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!visible) return;
    setMessage('');
    if (!proReady) return;
    setLoading(true);
    getPlans()
      .then((p) => {
        setPlans(p);
        const life = p.find((x) => x.lifetime);
        setSelected((life || p[0] || {}).id || null);
      })
      .catch(() => setMessage("Couldn't load prices. Check your internet."))
      .finally(() => setLoading(false));
  }, [visible]);

  const plan = plans.find((p) => p.id === selected);

  const doBuy = async () => {
    if (!plan) return;
    setBusy(true);
    setMessage('');
    try {
      const ok = await buy(plan);
      if (ok) onClose(true);
    } catch (e) {
      setMessage((e && e.message) || 'The purchase did not go through.');
    }
    setBusy(false);
  };

  const doRestore = async () => {
    setBusy(true);
    setMessage('');
    try {
      const ok = await restore();
      if (ok) onClose(true);
      else setMessage('No Pro purchase found for this account.');
    } catch (e) {
      setMessage((e && e.message) || "Couldn't restore. Try again.");
    }
    setBusy(false);
  };

  const store = Platform.OS === 'ios' ? 'Apple ID' : 'Google Play account';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => onClose(false)}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView>
            <View style={styles.badge}><Text style={styles.badgeText}>PRO</Text></View>
            <Text style={styles.title}>Did I? Pro</Text>
            <Text style={styles.reason}>{REASONS[reason] || REASONS.upgrade}</Text>

            <View style={styles.perks}>
              <Text style={styles.perk}>✓  Unlimited buttons</Text>
              <Text style={styles.perk}>✓  Reminders if you forget</Text>
              <Text style={styles.perk}>✓  Family sharing: see who did what</Text>
              <Text style={styles.perk}>✓  Invite as many people as you want</Text>
              <Text style={styles.perk}>✓  Support a small independent app</Text>
            </View>

            {!proReady && (
              <Text style={styles.note}>Purchases aren't connected yet. Add your RevenueCat keys to .env (see README.md).</Text>
            )}
            {loading && <ActivityIndicator style={{ marginVertical: 16 }} />}

            {plans.map((p) => (
              <TouchableOpacity
                key={p.id}
                style={[styles.plan, selected === p.id && styles.planOn]}
                onPress={() => setSelected(p.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: selected === p.id }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.planTitle}>{p.title}{p.lifetime ? '  ·  Best value' : ''}</Text>
                  <Text style={styles.planNote}>{p.note}</Text>
                </View>
                <Text style={styles.planPrice}>{p.price}</Text>
              </TouchableOpacity>
            ))}

            {plans.length > 0 && (
              <TouchableOpacity style={[styles.buy, (!plan || busy) && styles.disabled]} disabled={!plan || busy} onPress={doBuy}>
                {busy ? <ActivityIndicator color="#FFF" /> : (
                  <Text style={styles.buyText}>{plan && plan.lifetime ? `Unlock for ${plan.price}` : `Continue${plan ? ' · ' + plan.price : ''}`}</Text>
                )}
              </TouchableOpacity>
            )}

            {!!message && <Text style={styles.error}>{message}</Text>}

            {proReady && (
              <TouchableOpacity style={styles.link} disabled={busy} onPress={doRestore}>
                <Text style={styles.linkText}>Restore purchase</Text>
              </TouchableOpacity>
            )}

            <Text style={styles.legal}>
              Monthly is charged to your {store} and renews automatically each month unless you cancel at least 24 hours before the end of the current period. Manage or cancel any time in your {store} settings. Lifetime is a one-time payment.
            </Text>
            <View style={styles.legalLinks}>
              <Text style={styles.legalLink} onPress={() => Linking.openURL(TERMS_URL)}>Terms of Use</Text>
              <Text style={styles.legalDot}>·</Text>
              <Text style={styles.legalLink} onPress={() => Linking.openURL(PRIVACY_URL)}>Privacy Policy</Text>
            </View>

            <TouchableOpacity style={styles.close} onPress={() => onClose(false)}>
              <Text style={styles.closeText}>Not now</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 24, paddingBottom: 40, maxHeight: '92%' },
  badge: { alignSelf: 'flex-start', backgroundColor: '#14161A', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { color: '#4ADE80', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  title: { fontSize: 32, fontWeight: '800', color: '#14161A', marginTop: 10 },
  reason: { fontSize: 16, color: '#4B5563', marginTop: 6, lineHeight: 22 },
  perks: { marginVertical: 18, gap: 8 },
  perk: { fontSize: 17, color: '#14161A', fontWeight: '600' },
  note: { fontSize: 15, color: '#6B7280', marginBottom: 12, lineHeight: 21 },
  plan: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderColor: '#E2E5EA', borderRadius: 16, padding: 16, marginBottom: 10 },
  planOn: { borderColor: '#22C55E', backgroundColor: '#E7F8EE' },
  planTitle: { fontSize: 17, fontWeight: '800', color: '#14161A' },
  planNote: { fontSize: 13, color: '#4B5563', marginTop: 2 },
  planPrice: { fontSize: 18, fontWeight: '800', color: '#14161A', marginLeft: 10 },
  buy: { backgroundColor: '#22C55E', borderRadius: 16, padding: 17, alignItems: 'center', marginTop: 6 },
  buyText: { color: '#FFF', fontWeight: '800', fontSize: 18 },
  disabled: { opacity: 0.5 },
  error: { color: '#B91C1C', marginTop: 12, fontSize: 15, textAlign: 'center' },
  link: { padding: 14, alignItems: 'center' },
  linkText: { color: '#15803D', fontWeight: '700', fontSize: 16 },
  legal: { fontSize: 12, color: '#6B7280', lineHeight: 17, marginTop: 6, textAlign: 'center' },
  legalLinks: { flexDirection: 'row', justifyContent: 'center', marginTop: 8 },
  legalLink: { fontSize: 13, color: '#15803D', fontWeight: '600', textDecorationLine: 'underline', padding: 4 },
  legalDot: { fontSize: 13, color: '#6B7280', padding: 4 },
  close: { marginTop: 8, padding: 14, alignItems: 'center' },
  closeText: { color: '#6B7280', fontSize: 16, fontWeight: '600' },
});
