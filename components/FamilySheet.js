import React, { useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Modal, TextInput, ScrollView,
  ActivityIndicator, Share, KeyboardAvoidingView, Platform,
} from 'react-native';

export default function FamilySheet({
  visible, onClose, ready, family, members, onCreate, onJoin, onLeave, isPro, onNeedPro,
}) {
  const [myName, setMyName] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (fn) => {
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e && e.message) || 'Something went wrong. Check your internet.');
    }
    setBusy(false);
  };

  const share = () => {
    Share.share({
      message: `Join our family on "Did I?" so we all see who locked the door, fed the dog, and more. Open the app → 👨‍👩‍👧 → Join, and enter code: ${family.code}`,
    }).catch(() => {});
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>👨‍👩‍👧 Family</Text>

            {!ready && (
              <Text style={styles.note}>
                Family sharing isn't connected yet. Add your Supabase keys to the .env file (see README.md), then restart the app.
              </Text>
            )}

            {ready && family && (
              <>
                <Text style={styles.label}>{family.name}</Text>
                <Text style={styles.small}>Family code</Text>
                <Text style={styles.code}>{family.code}</Text>
                <TouchableOpacity style={styles.primary} onPress={share}>
                  <Text style={styles.primaryText}>Invite someone</Text>
                </TouchableOpacity>

                <Text style={[styles.small, { marginTop: 22 }]}>In this family</Text>
                {members.map((m) => (
                  <Text key={m.user_id} style={styles.member}>
                    • {m.name}{m.name === family.myName ? ' (you)' : ''}
                  </Text>
                ))}

                <TouchableOpacity style={styles.danger} disabled={busy} onPress={() => run(onLeave)}>
                  <Text style={styles.dangerText}>Leave family</Text>
                </TouchableOpacity>
                <Text style={styles.note}>
                  If you leave, you go back to your own buttons on this phone.
                </Text>
              </>
            )}

            {ready && !family && (
              <>
                <Text style={styles.note}>
                  Share your buttons with everyone at home. When someone taps "Fed the dog", everyone sees it.
                </Text>

                <Text style={styles.small}>Your name</Text>
                <TextInput style={styles.input} placeholder="e.g. Mom, Ismail" value={myName} onChangeText={setMyName} maxLength={20} />

                <Text style={styles.section}>Start a new family</Text>
                <TextInput style={styles.input} placeholder="Family name (e.g. The Mahamat home)" value={familyName} onChangeText={setFamilyName} maxLength={30} />
                <TouchableOpacity
                  style={[styles.primary, isPro && !myName.trim() && styles.disabled]}
                  disabled={busy || (isPro && !myName.trim())}
                  onPress={() => (isPro ? run(() => onCreate(myName.trim(), familyName.trim())) : onNeedPro())}
                >
                  <Text style={styles.primaryText}>{isPro ? 'Create family' : 'Create family · Pro'}</Text>
                </TouchableOpacity>
                {!isPro && <Text style={styles.note}>Joining a family is free. Creating one is part of Pro.</Text>}

                <Text style={styles.section}>Or join one</Text>
                <TextInput
                  style={[styles.input, styles.codeInput]}
                  placeholder="CODE"
                  value={code}
                  onChangeText={(t) => setCode(t.toUpperCase())}
                  autoCapitalize="characters"
                  maxLength={6}
                />
                <TouchableOpacity
                  style={[styles.secondary, (!myName.trim() || code.trim().length < 6) && styles.disabled]}
                  disabled={busy || !myName.trim() || code.trim().length < 6}
                  onPress={() => run(() => onJoin(code.trim(), myName.trim()))}
                >
                  <Text style={styles.secondaryText}>Join family</Text>
                </TouchableOpacity>
              </>
            )}

            {busy && <ActivityIndicator style={{ marginTop: 14 }} />}
            {!!error && <Text style={styles.error}>{error}</Text>}

            <TouchableOpacity style={styles.close} onPress={onClose}>
              <Text style={styles.closeText}>Close</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 22, paddingBottom: 40, maxHeight: '90%' },
  title: { fontSize: 24, fontWeight: '800', color: '#14161A', marginBottom: 10 },
  label: { fontSize: 20, fontWeight: '700', color: '#14161A', marginBottom: 12 },
  small: { fontSize: 13, color: '#6B7280', fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
  section: { fontSize: 17, fontWeight: '800', color: '#14161A', marginTop: 22, marginBottom: 8 },
  code: { fontSize: 40, fontWeight: '800', letterSpacing: 6, color: '#15803D', marginBottom: 12 },
  member: { fontSize: 17, color: '#374151', paddingVertical: 3 },
  note: { fontSize: 15, color: '#6B7280', marginVertical: 10, lineHeight: 21 },
  input: { borderWidth: 1.5, borderColor: '#E2E5EA', borderRadius: 14, padding: 14, fontSize: 17, marginBottom: 10 },
  codeInput: { letterSpacing: 6, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  primary: { padding: 16, borderRadius: 14, backgroundColor: '#22C55E', alignItems: 'center' },
  primaryText: { color: '#FFF', fontWeight: '800', fontSize: 17 },
  secondary: { padding: 16, borderRadius: 14, backgroundColor: '#E7F8EE', alignItems: 'center' },
  secondaryText: { color: '#15803D', fontWeight: '800', fontSize: 17 },
  disabled: { opacity: 0.4 },
  danger: { marginTop: 24, padding: 14, borderRadius: 14, backgroundColor: '#FEE2E2', alignItems: 'center' },
  dangerText: { color: '#B91C1C', fontWeight: '700', fontSize: 16 },
  error: { color: '#B91C1C', marginTop: 12, fontSize: 15 },
  close: { marginTop: 14, padding: 14, alignItems: 'center' },
  closeText: { color: '#6B7280', fontSize: 16, fontWeight: '600' },
});
