import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  TextInput,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getServerUrl, setServerUrl } from '../config';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';

const STATUS_PRESETS = ['Active', 'Chilling', 'Studying', 'Down to hang', 'Busy'];

export default function ProfileScreen() {
  const {
    user,
    stats,
    refreshUser,
    updateProfile,
    uploadAvatar,
    changePassword,
    setSubscriptionTier,
    logout,
  } = useAuth();
  const { theme, themeId, selectTheme, themes } = useTheme();

  const [serverInput, setServerInput] = useState(getServerUrl());
  const [busy, setBusy] = useState(false);

  // Edit profile modal
  const [editModal, setEditModal] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [birthday, setBirthday] = useState(user?.birthday || '');
  const [statusText, setStatusText] = useState(user?.status_text || 'Active');

  // Password modal
  const [pwModal, setPwModal] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');

  // Razorpay Checkout Modal
  const [razorpayModal, setRazorpayModal] = useState(false);
  const [payMethod, setPayMethod] = useState('upi'); // 'upi' | 'card' | 'netbanking'
  const [upiId, setUpiId] = useState('himanshu@okicici');
  const [paying, setPaying] = useState(false);

  useFocusEffect(
    useCallback(() => {
      refreshUser();
    }, [refreshUser])
  );

  const isPro = user?.subscription_tier === 'pro';

  async function handlePickDp() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo library access to update your DP.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.65,
      base64: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      try {
        await uploadAvatar(result.assets[0]);
        Alert.alert('Updated', 'Profile photo updated!');
      } catch (err) {
        Alert.alert('Upload Error', err.message);
      }
    }
  }

  function openEditModal() {
    setName(user?.name || '');
    setUsername(user?.username || '');
    setBio(user?.bio || '');
    setBirthday(user?.birthday || '');
    setStatusText(user?.status_text || 'Active');
    setEditModal(true);
  }

  async function handleSaveProfile() {
    try {
      setBusy(true);
      await updateProfile({ name, username, bio, birthday, statusText });
      setEditModal(false);
      Alert.alert('Saved', 'Your profile has been updated.');
    } catch (err) {
      Alert.alert('Update Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword() {
    try {
      setBusy(true);
      const data = await changePassword(currentPw, newPw);
      setPwModal(false);
      setCurrentPw('');
      setNewPw('');
      Alert.alert('Done', data.message);
    } catch (err) {
      Alert.alert('Password Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRazorpayPay() {
    if (payMethod === 'upi' && !upiId.includes('@')) {
      Alert.alert('Invalid UPI ID', 'Please enter a valid UPI ID (e.g. name@okaxis)');
      return;
    }
    try {
      setPaying(true);
      await new Promise((r) => setTimeout(r, 1200));
      const data = await setSubscriptionTier('pro');
      setRazorpayModal(false);
      const txId = `pay_CS${Date.now().toString().slice(-6)}`;
      Alert.alert('Payment Successful (₹99)', `Receipt: ${txId}\n${data.message}`);
    } catch (err) {
      Alert.alert('Payment Failed', err.message);
    } finally {
      setPaying(false);
    }
  }

  async function handleDowngrade() {
    try {
      setBusy(true);
      const data = await setSubscriptionTier('free');
      Alert.alert('Plan Updated', data.message);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveServer() {
    const updated = await setServerUrl(serverInput);
    setServerInput(updated);
    Alert.alert('Saved', `Connected to ${updated}`);
  }

  return (
    <ScreenBackground>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        {/* Instagram-style Profile Header: DP + Name + @username + Bio right below! */}
        <View style={[styles.profileCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.profileTop}>
            <TouchableOpacity onPress={handlePickDp} style={styles.dpWrap}>
              <Avatar
                name={user?.name}
                avatarUrl={user?.avatar_url}
                color={user?.avatar_color || theme.accent}
                size={72}
              />
              <View style={[styles.dpCamBadge, { backgroundColor: theme.primary }]}>
                <Ionicons name="camera" size={12} color={theme.primaryText || '#fff'} />
              </View>
            </TouchableOpacity>

            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[styles.name, { color: theme.ink }]}>{user?.name}</Text>
                {isPro && (
                  <View style={[styles.proBadge, { backgroundColor: theme.proBg }]}>
                    <Text style={[styles.proBadgeText, { color: theme.proText }]}>PRO</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.handle, { color: theme.textMuted }]}>@{user?.username}</Text>
              <Text
                style={[
                  styles.bioInline,
                  { color: user?.bio ? theme.inkSoft : theme.placeholder },
                ]}
              >
                {user?.bio || 'Tap Edit to add your bio...'}
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.editBtn, { borderColor: theme.border }]}
              onPress={openEditModal}
            >
              <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>Edit</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.accountMetaRow, { borderTopColor: theme.border }]}>
            <View style={[styles.statusPill, { backgroundColor: theme.accentSoft }]}>
              <Text style={[styles.statusPillText, { color: theme.accentText }]}>
                {user?.status_text || 'Active'}
              </Text>
            </View>
            <View style={styles.metaChip}>
              <Ionicons name="gift-outline" size={14} color={theme.textMuted} />
              <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                {user?.birthday ? `B'day: ${user.birthday}` : 'No bday set'}
              </Text>
            </View>
            <View style={styles.metaChip}>
              <Ionicons name="flame-outline" size={14} color={theme.warning} />
              <Text style={{ color: theme.inkSoft, fontSize: 12, fontWeight: '600' }}>
                {stats.bestStreak}d streak
              </Text>
            </View>
          </View>

          <View style={[styles.statsRow, { backgroundColor: theme.surfaceMuted }]}>
            <View style={styles.statBox}>
              <Text style={[styles.statNum, { color: theme.ink }]}>{stats.friendsCount}</Text>
              <Text style={[styles.statLbl, { color: theme.textMuted }]}>Friends</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statNum, { color: theme.ink }]}>{stats.groupsCount}</Text>
              <Text style={[styles.statLbl, { color: theme.textMuted }]}>Spaces</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statNum, { color: theme.ink }]}>{stats.photosCount}</Text>
              <Text style={[styles.statLbl, { color: theme.textMuted }]}>Photos</Text>
            </View>
          </View>
        </View>

        {/* Appearance / Theme Picker */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>Appearance & Themes</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 20 }}>
          {themes.map((t) => {
            const active = t.id === themeId;
            return (
              <TouchableOpacity
                key={t.id}
                style={[
                  styles.themeCard,
                  {
                    backgroundColor: t.surface,
                    borderColor: active ? theme.accent : t.border,
                    borderWidth: active ? 2 : 1,
                  },
                ]}
                onPress={() => selectTheme(t.id)}
              >
                <View style={styles.swatchRow}>
                  <View style={[styles.swatch, { backgroundColor: t.bg }]} />
                  <View style={[styles.swatch, { backgroundColor: t.accent }]} />
                  <View style={[styles.swatch, { backgroundColor: t.primary }]} />
                </View>
                <Text style={[styles.themeName, { color: t.ink }]}>{t.name}</Text>
                <Text style={[styles.themeBadge, { color: t.textMuted }]}>{t.badge}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Account Security */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>Account & Security</Text>
        <View style={[styles.menuCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <TouchableOpacity style={styles.menuRow} onPress={openEditModal}>
            <Ionicons name="person-outline" size={18} color={theme.inkSoft} />
            <Text style={[styles.menuText, { color: theme.ink }]}>Edit Profile, Username, Bio & Birthday</Text>
            <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
          </TouchableOpacity>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <TouchableOpacity style={styles.menuRow} onPress={() => setPwModal(true)}>
            <Ionicons name="lock-closed-outline" size={18} color={theme.inkSoft} />
            <Text style={[styles.menuText, { color: theme.ink }]}>Change Password</Text>
            <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
          </TouchableOpacity>
        </View>

        {/* Subscription Card (₹99/mo + Razorpay Checkout) */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>Membership</Text>
        <View
          style={[
            styles.planCard,
            { backgroundColor: theme.surface, borderColor: isPro ? theme.accent : theme.border },
          ]}
        >
          <View style={styles.planHeader}>
            <Text style={[styles.planTitle, { color: theme.ink }]}>
              {isPro ? 'CircleSpace Pro' : 'Free Plan'}
            </Text>
            <Text style={[styles.price, { color: theme.accentText }]}>
              {isPro ? '₹99/mo' : 'Free'}
            </Text>
          </View>

          <View style={styles.featureList}>
            {[
              { ok: true, label: 'Unlimited Photo Wall + Retro Filters' },
              { ok: true, label: isPro ? 'Unlimited isolated spaces' : 'Up to 3 isolated spaces' },
              { ok: true, label: isPro ? 'Up to 50 members per space' : 'Up to 10 members per space' },
              { ok: isPro, label: 'Voice messages in group chat' },
              { ok: isPro, label: 'Pro badge across spaces' },
            ].map((item, idx) => (
              <View key={idx} style={styles.featureRow}>
                <Ionicons
                  name={item.ok ? 'checkmark-circle' : 'lock-closed-outline'}
                  size={16}
                  color={item.ok ? theme.success : theme.placeholder}
                />
                <Text style={{ color: item.ok ? theme.inkSoft : theme.placeholder, fontSize: 13 }}>
                  {item.label}
                </Text>
              </View>
            ))}
          </View>

          {isPro ? (
            <TouchableOpacity
              style={[styles.downgradeBtn, { backgroundColor: theme.surfaceMuted }]}
              onPress={handleDowngrade}
              disabled={busy}
            >
              <Text style={{ color: theme.inkSoft, fontWeight: '600', fontSize: 13 }}>
                Switch to Free Plan
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.upgradeBtn, { backgroundColor: theme.primary }]}
              onPress={() => setRazorpayModal(true)}
            >
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700', fontSize: 14 }}>
                Upgrade to Pro — ₹99/mo
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Server URL Config */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>Connection</Text>
        <View style={[styles.serverCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 6 }}>Backend Server URL</Text>
          <TextInput
            style={[
              styles.input,
              { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
            ]}
            value={serverInput}
            onChangeText={setServerInput}
            autoCapitalize="none"
            placeholder="https://circlespace-api.onrender.com"
            placeholderTextColor={theme.placeholder}
          />
          <TouchableOpacity
            style={[styles.saveBtn, { backgroundColor: theme.surfaceMuted }]}
            onPress={handleSaveServer}
          >
            <Text style={{ color: theme.ink, fontWeight: '600', fontSize: 13 }}>Save Server URL</Text>
          </TouchableOpacity>
        </View>

        {/* Logout */}
        <TouchableOpacity
          style={[styles.logoutBtn, { backgroundColor: theme.dangerSoft }]}
          onPress={logout}
        >
          <Ionicons name="log-out-outline" size={18} color={theme.danger} />
          <Text style={[styles.logoutText, { color: theme.danger }]}>Sign out</Text>
        </TouchableOpacity>

        {/* Razorpay Secure Checkout Sheet */}
        <Modal visible={razorpayModal} transparent animationType="slide">
          <View style={styles.sheetBackdrop}>
            <View style={[styles.razorpaySheet, { backgroundColor: theme.surface }]}>
              <View style={styles.razorpayHeader}>
                <View>
                  <Text style={styles.razorpayBrand}>Razorpay Checkout</Text>
                  <Text style={styles.razorpayOrder}>CircleSpace Pro • Monthly</Text>
                </View>
                <Text style={styles.razorpayAmount}>₹99</Text>
              </View>

              <View style={{ padding: 18 }}>
                <Text style={[styles.fieldLabel, { color: theme.inkSoft }]}>Choose Payment Method</Text>
                <View style={styles.payMethodsRow}>
                  {[
                    { id: 'upi', label: 'UPI / GPay', icon: 'qr-code-outline' },
                    { id: 'card', label: 'Card', icon: 'card-outline' },
                    { id: 'netbanking', label: 'Netbanking', icon: 'business-outline' },
                  ].map((m) => (
                    <TouchableOpacity
                      key={m.id}
                      style={[
                        styles.payMethodChip,
                        {
                          borderColor: payMethod === m.id ? '#1A459C' : theme.border,
                          backgroundColor: payMethod === m.id ? 'rgba(26,69,156,0.1)' : theme.surfaceMuted,
                        },
                      ]}
                      onPress={() => setPayMethod(m.id)}
                    >
                      <Ionicons
                        name={m.icon}
                        size={16}
                        color={payMethod === m.id ? '#1A459C' : theme.inkSoft}
                      />
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: payMethod === m.id ? '#1A459C' : theme.inkSoft,
                        }}
                      >
                        {m.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {payMethod === 'upi' && (
                  <TextInput
                    style={[
                      styles.input,
                      { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                    ]}
                    placeholder="Enter UPI ID (e.g. name@okicici)"
                    placeholderTextColor={theme.placeholder}
                    value={upiId}
                    onChangeText={setUpiId}
                  />
                )}

                {payMethod === 'card' && (
                  <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 12 }}>
                    Test Visa Card: 4111 •••• •••• 1111 (Demo Gateway)
                  </Text>
                )}

                {payMethod === 'netbanking' && (
                  <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 12 }}>
                    Selected Bank: SBI / HDFC Test Netbanking
                  </Text>
                )}

                <View style={styles.modalActions}>
                  <TouchableOpacity onPress={() => setRazorpayModal(false)} style={{ padding: 10 }}>
                    <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.razorpayPayBtn}
                    onPress={handleRazorpayPay}
                    disabled={paying}
                  >
                    {paying ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                        Pay ₹99 Securely
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        </Modal>

        {/* Edit Profile Modal */}
        <Modal visible={editModal} transparent animationType="slide">
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Edit Profile</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="Full Name"
                placeholderTextColor={theme.placeholder}
                value={name}
                onChangeText={setName}
              />
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="Username"
                placeholderTextColor={theme.placeholder}
                autoCapitalize="none"
                value={username}
                onChangeText={setUsername}
              />
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="Bio (like Instagram)"
                placeholderTextColor={theme.placeholder}
                value={bio}
                onChangeText={setBio}
              />
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="Birthday (e.g. 14 Aug 2006)"
                placeholderTextColor={theme.placeholder}
                value={birthday}
                onChangeText={setBirthday}
              />

              <Text style={{ color: theme.inkSoft, fontSize: 12, fontWeight: '600', marginBottom: 6 }}>
                Account Status
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                {STATUS_PRESETS.map((st) => (
                  <TouchableOpacity
                    key={st}
                    style={[
                      styles.statusChip,
                      { backgroundColor: statusText === st ? theme.accent : theme.surfaceMuted },
                    ]}
                    onPress={() => setStatusText(st)}
                  >
                    <Text style={{ color: statusText === st ? '#fff' : theme.inkSoft, fontSize: 12, fontWeight: '600' }}>
                      {st}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={styles.modalActions}>
                <TouchableOpacity onPress={() => setEditModal(false)} style={{ padding: 10 }}>
                  <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryModalBtn, { backgroundColor: theme.primary }]}
                  onPress={handleSaveProfile}
                  disabled={busy}
                >
                  <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Save</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Change Password Modal */}
        <Modal visible={pwModal} transparent animationType="slide">
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Change Password</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="Current password"
                placeholderTextColor={theme.placeholder}
                secureTextEntry
                value={currentPw}
                onChangeText={setCurrentPw}
              />
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="New password (min 6 chars)"
                placeholderTextColor={theme.placeholder}
                secureTextEntry
                value={newPw}
                onChangeText={setNewPw}
              />
              <View style={styles.modalActions}>
                <TouchableOpacity onPress={() => setPwModal(false)} style={{ padding: 10 }}>
                  <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryModalBtn, { backgroundColor: theme.primary }]}
                  onPress={handleChangePassword}
                  disabled={busy}
                >
                  <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Update</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  profileCard: { borderRadius: 18, padding: 16, borderWidth: 1, marginBottom: 20 },
  profileTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  dpWrap: { position: 'relative' },
  dpCamBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 19, fontWeight: '800' },
  handle: { fontSize: 13, marginTop: 1 },
  bioInline: { fontSize: 13, marginTop: 5, lineHeight: 18 },
  statusPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  editBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  proBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  proBadgeText: { fontSize: 10, fontWeight: '800' },
  accountMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 12,
    borderTopWidth: 1,
  },
  metaChip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statsRow: { flexDirection: 'row', borderRadius: 12, paddingVertical: 10, marginTop: 12 },
  statBox: { flex: 1, alignItems: 'center' },
  statNum: { fontSize: 16, fontWeight: '800' },
  statLbl: { fontSize: 11, marginTop: 1 },
  sectionTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8 },
  themeCard: { width: 126, padding: 12, borderRadius: 14, marginRight: 10 },
  swatchRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  swatch: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)' },
  themeName: { fontSize: 13, fontWeight: '700' },
  themeBadge: { fontSize: 11, marginTop: 1 },
  menuCard: { borderRadius: 14, borderWidth: 1, marginBottom: 20 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  menuText: { flex: 1, fontSize: 14, fontWeight: '600' },
  divider: { height: 1 },
  planCard: { borderRadius: 16, padding: 18, borderWidth: 1, marginBottom: 20 },
  planHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  planTitle: { fontSize: 17, fontWeight: '700' },
  price: { fontSize: 16, fontWeight: '700' },
  featureList: { gap: 8, marginBottom: 16 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  upgradeBtn: { paddingVertical: 13, borderRadius: 11, alignItems: 'center' },
  downgradeBtn: { paddingVertical: 11, borderRadius: 11, alignItems: 'center' },
  serverCard: { borderRadius: 14, padding: 14, borderWidth: 1, marginBottom: 20 },
  input: { borderRadius: 9, padding: 11, borderWidth: 1, marginBottom: 10, fontSize: 13 },
  saveBtn: { paddingVertical: 10, borderRadius: 9, alignItems: 'center' },
  logoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 13, borderRadius: 12 },
  logoutText: { fontWeight: '700', fontSize: 14 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  razorpaySheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden' },
  razorpayHeader: {
    backgroundColor: '#1A459C',
    padding: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  razorpayBrand: { color: '#fff', fontSize: 16, fontWeight: '800' },
  razorpayOrder: { color: 'rgba(255,255,255,0.8)', fontSize: 12, marginTop: 2 },
  razorpayAmount: { color: '#fff', fontSize: 22, fontWeight: '900' },
  fieldLabel: { fontSize: 12, fontWeight: '700', marginBottom: 8 },
  payMethodsRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  payMethodChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  razorpayPayBtn: {
    backgroundColor: '#1A459C',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 10,
    minWidth: 150,
    alignItems: 'center',
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12 },
  statusChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, marginRight: 8 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  primaryModalBtn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
});
