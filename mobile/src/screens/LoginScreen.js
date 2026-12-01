import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Modal,
  ScrollView,
  Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  getServerUrl,
  setServerUrl,
  getGoogleClientId,
  setGoogleClientId,
} from '../config';
import ScreenBackground from '../components/ScreenBackground';
import BrandLogo from '../components/BrandLogo';

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const { login, register, loginWithGoogle } = useAuth();
  const { theme } = useTheme();
  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  // Interactive landing step vs auth card
  const [showAuthCard, setShowAuthCard] = useState(false);

  // Google account sheet (real OAuth when Client ID set + fallback demo chooser)
  const [googleModal, setGoogleModal] = useState(false);
  const [googleName, setGoogleName] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');
  const [clientIdInput, setClientIdInput] = useState(getGoogleClientId());

  const [serverModal, setServerModal] = useState(false);
  const [customUrl, setCustomUrl] = useState(getServerUrl());

  // Glimmering / floating animation for landing tagline & hero
  const shimmerAnim = useRef(new Animated.Value(0)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerAnim, { toValue: 1, duration: 1600, useNativeDriver: true }),
        Animated.timing(shimmerAnim, { toValue: 0, duration: 1600, useNativeDriver: true }),
      ])
    ).start();

    Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: -6, duration: 1800, useNativeDriver: true }),
        Animated.timing(floatAnim, { toValue: 0, duration: 1800, useNativeDriver: true }),
      ])
    ).start();
  }, [shimmerAnim, floatAnim]);

  const taglineOpacity = shimmerAnim.interpolate({ inputRange: [0, 1], outputRange: [0.78, 1] });
  const taglineScale = shimmerAnim.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1.02] });

  async function handleSubmit() {
    try {
      setBusy(true);
      if (isRegister) {
        await register(name, username, email, password);
      } else {
        await login(email, password);
      }
    } catch (err) {
      Alert.alert('Could not sign in', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleWebOAuth() {
    const clientId = getGoogleClientId();
    if (!clientId) {
      setGoogleModal(true);
      return;
    }
    try {
      setBusy(true);
      const redirectUri = AuthSession.makeRedirectUri({ scheme: 'circlespace' });
      const authUrl =
        `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&response_type=token&scope=${encodeURIComponent('profile email')}&prompt=select_account`;

      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);
      if (result.type === 'success' && result.url) {
        const match = result.url.match(/access_token=([^&]+)/);
        if (match?.[1]) {
          const userInfoRes = await fetch('https://www.googleapis.com/userinfo/v2/me', {
            headers: { Authorization: `Bearer ${match[1]}` },
          });
          const profile = await userInfoRes.json();
          if (profile.email) {
            await loginWithGoogle(profile.email, profile.name || '', profile.picture || '');
            return;
          }
        }
      }
    } catch (err) {
      Alert.alert('Google OAuth Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleDemoSubmit() {
    if (!googleEmail.trim() || !googleEmail.includes('@')) {
      Alert.alert('Valid Gmail Required', 'Please enter a valid Google email address.');
      return;
    }
    try {
      setBusy(true);
      await loginWithGoogle(googleEmail, googleName, '');
      setGoogleModal(false);
    } catch (err) {
      Alert.alert('Google Sign-In Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveGoogleClientId() {
    const saved = await setGoogleClientId(clientIdInput);
    setClientIdInput(saved);
    Alert.alert(
      saved ? 'Google OAuth Ready' : 'Cleared',
      saved
        ? 'Now tapping Continue with Google will open the Google account chooser!'
        : 'Google Client ID cleared.'
    );
  }

  async function handleSaveServer() {
    const updated = await setServerUrl(customUrl);
    setCustomUrl(updated);
    setServerModal(false);
    Alert.alert('Updated', `Connected to ${updated}`);
  }

  return (
    <ScreenBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {/* Interactive Hero Section */}
            <Animated.View style={[styles.brandBox, { transform: [{ translateY: floatAnim }] }]}>
              <BrandLogo size={72} />

              {/* 3D Layered Title */}
              <View style={styles.title3dWrap}>
                <Text style={[styles.titleShadow, { color: theme.accent }]}>CircleSpace</Text>
                <Text style={[styles.title, { color: theme.ink }]}>CircleSpace</Text>
              </View>

              {/* Glittering / Shimmering Styled Tagline */}
              <Animated.View
                style={[
                  styles.taglinePill,
                  {
                    backgroundColor: theme.accentSoft,
                    borderColor: theme.accent,
                    opacity: taglineOpacity,
                    transform: [{ scale: taglineScale }],
                  },
                ]}
              >
                <Ionicons name="sparkles" size={14} color={theme.accentText} />
                <Text style={[styles.tagline, { color: theme.accentText }]}>
                  Create memories with us and your friends
                </Text>
                <Ionicons name="sparkles" size={14} color={theme.accentText} />
              </Animated.View>
            </Animated.View>

            {!showAuthCard ? (
              /* Interactive Welcome Showcase */
              <View style={styles.landingShowcase}>
                <View style={styles.pillGrid}>
                  {[
                    { icon: 'albums-outline', title: 'Private Spaces', sub: 'School & College separate' },
                    { icon: 'chatbubbles-outline', title: 'Direct + Groups', sub: '1-on-1 & group rooms' },
                    { icon: 'camera-outline', title: 'Retro Photo Wall', sub: 'Filters & daily streaks' },
                    { icon: 'alarm-outline', title: 'Smart Plans', sub: 'Polls & 1-hr reminders' },
                  ].map((f, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.featureTile,
                        { backgroundColor: theme.surface, borderColor: theme.border },
                      ]}
                    >
                      <View style={[styles.tileIcon, { backgroundColor: theme.accentSoft }]}>
                        <Ionicons name={f.icon} size={18} color={theme.accentText} />
                      </View>
                      <Text style={[styles.tileTitle, { color: theme.ink }]}>{f.title}</Text>
                      <Text style={[styles.tileSub, { color: theme.textMuted }]}>{f.sub}</Text>
                    </View>
                  ))}
                </View>

                <TouchableOpacity
                  style={[styles.heroCtaBtn, { backgroundColor: theme.primary }]}
                  activeOpacity={0.85}
                  onPress={() => {
                    setIsRegister(true);
                    setShowAuthCard(true);
                  }}
                >
                  <Text style={[styles.heroCtaText, { color: theme.primaryText || '#fff' }]}>
                    Get Started
                  </Text>
                  <Ionicons name="arrow-forward" size={18} color={theme.primaryText || '#fff'} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.heroSecondaryBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}
                  onPress={() => {
                    setIsRegister(false);
                    setShowAuthCard(true);
                  }}
                >
                  <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>
                    I already have an account
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              /* Auth Card */
              <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={[styles.segmentWrap, { backgroundColor: theme.surfaceMuted }]}>
                  <TouchableOpacity
                    style={[styles.segmentBtn, !isRegister && { backgroundColor: theme.surface }]}
                    onPress={() => setIsRegister(false)}
                  >
                    <Text style={[styles.segmentText, { color: !isRegister ? theme.ink : theme.textMuted }]}>
                      Sign in
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.segmentBtn, isRegister && { backgroundColor: theme.surface }]}
                    onPress={() => setIsRegister(true)}
                  >
                    <Text style={[styles.segmentText, { color: isRegister ? theme.ink : theme.textMuted }]}>
                      Create account
                    </Text>
                  </TouchableOpacity>
                </View>

                {isRegister && (
                  <>
                    <Text style={[styles.fieldLabel, { color: theme.inkSoft }]}>Full Name</Text>
                    <TextInput
                      style={[
                        styles.input,
                        { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                      ]}
                      placeholder="Himanshu Verma"
                      placeholderTextColor={theme.placeholder}
                      value={name}
                      onChangeText={setName}
                    />
                    <Text style={[styles.fieldLabel, { color: theme.inkSoft }]}>Username</Text>
                    <TextInput
                      style={[
                        styles.input,
                        { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                      ]}
                      placeholder="himanshu_07"
                      placeholderTextColor={theme.placeholder}
                      autoCapitalize="none"
                      value={username}
                      onChangeText={setUsername}
                    />
                  </>
                )}

                <Text style={[styles.fieldLabel, { color: theme.inkSoft }]}>
                  {isRegister ? 'Email' : 'Email or Username'}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                  ]}
                  placeholder={isRegister ? 'you@college.edu' : 'Enter email or username'}
                  placeholderTextColor={theme.placeholder}
                  autoCapitalize="none"
                  keyboardType={isRegister ? 'email-address' : 'default'}
                  value={email}
                  onChangeText={setEmail}
                />

                <Text style={[styles.fieldLabel, { color: theme.inkSoft }]}>Password</Text>
                <View
                  style={[
                    styles.passwordWrap,
                    { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                  ]}
                >
                  <TextInput
                    style={[styles.passwordInput, { color: theme.ink }]}
                    placeholder="Minimum 6 characters"
                    placeholderTextColor={theme.placeholder}
                    secureTextEntry={!showPassword}
                    value={password}
                    onChangeText={setPassword}
                  />
                  <TouchableOpacity onPress={() => setShowPassword((prev) => !prev)} style={{ padding: 6 }}>
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={19}
                      color={theme.textMuted}
                    />
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: theme.primary },
                    busy && { opacity: 0.65 },
                  ]}
                  onPress={handleSubmit}
                  disabled={busy}
                >
                  <Text style={[styles.primaryBtnText, { color: theme.primaryText || '#fff' }]}>
                    {busy ? 'Please wait...' : isRegister ? 'Create Account' : 'Continue'}
                  </Text>
                </TouchableOpacity>

                <View style={styles.orRow}>
                  <View style={[styles.orLine, { backgroundColor: theme.border }]} />
                  <Text style={[styles.orText, { color: theme.textMuted }]}>OR</Text>
                  <View style={[styles.orLine, { backgroundColor: theme.border }]} />
                </View>

                <TouchableOpacity
                  style={[styles.googleBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
                  onPress={handleGoogleWebOAuth}
                >
                  <Ionicons name="logo-google" size={18} color="#DB4437" />
                  <Text style={[styles.googleBtnText, { color: theme.ink }]}>
                    {isRegister ? 'Sign up with Google' : 'Continue with Google'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setShowAuthCard(false)}
                  style={{ alignSelf: 'center', marginTop: 14 }}
                >
                  <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '600' }}>
                    ← Back to overview
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity style={styles.serverLink} onPress={() => setServerModal(true)}>
              <Ionicons name="settings-outline" size={14} color={theme.textMuted} />
              <Text style={[styles.serverLinkText, { color: theme.textMuted }]}>
                Server & OAuth Settings
              </Text>
            </TouchableOpacity>
          </ScrollView>

          {/* Google Account Sheet (When Google Client ID isn't configured yet) */}
          <Modal visible={googleModal} transparent animationType="slide">
            <View style={styles.sheetBackdrop}>
              <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
                <View style={styles.googleHeader}>
                  <Ionicons name="logo-google" size={22} color="#DB4437" />
                  <Text style={[styles.modalTitle, { color: theme.ink, marginBottom: 0 }]}>
                    Google Sign-In
                  </Text>
                </View>
                <Text style={[styles.modalDesc, { color: theme.textMuted, marginTop: 6 }]}>
                  Real Google Web Sign-In requires a Google Cloud OAuth Client ID (add it in Server & OAuth Settings). Use quick Gmail sign-in below to test right now:
                </Text>
                <TouchableOpacity
                  onPress={() => WebBrowser.openBrowserAsync('https://console.cloud.google.com/apis/credentials')}
                  style={{ marginBottom: 12 }}
                >
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                    Open Google Cloud Console in Browser →
                  </Text>
                </TouchableOpacity>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                  ]}
                  placeholder="Your Name"
                  placeholderTextColor={theme.placeholder}
                  value={googleName}
                  onChangeText={setGoogleName}
                />
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                  ]}
                  placeholder="yourname@gmail.com"
                  placeholderTextColor={theme.placeholder}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={googleEmail}
                  onChangeText={setGoogleEmail}
                />
                <View style={styles.modalActions}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={() => setGoogleModal(false)}>
                    <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.saveBtn, { backgroundColor: theme.primary }]}
                    onPress={handleGoogleDemoSubmit}
                    disabled={busy}
                  >
                    <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>
                      {busy ? 'Signing in...' : 'Continue'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>

          {/* Server & Google OAuth Settings Modal */}
          <Modal visible={serverModal} transparent animationType="fade">
            <View style={styles.modalBackdrop}>
              <View style={[styles.modalCard, { backgroundColor: theme.surface }]}>
                <Text style={[styles.modalTitle, { color: theme.ink }]}>Connection & Google OAuth</Text>
                <Text style={[styles.fieldLabel, { color: theme.inkSoft, marginTop: 6 }]}>
                  Backend Server URL
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                  ]}
                  value={customUrl}
                  onChangeText={setCustomUrl}
                  autoCapitalize="none"
                  placeholder="https://circlespace-api.onrender.com"
                  placeholderTextColor={theme.placeholder}
                />

                <Text style={[styles.fieldLabel, { color: theme.inkSoft }]}>
                  Google OAuth Client ID (Optional — for real browser chooser)
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                  ]}
                  value={clientIdInput}
                  onChangeText={setClientIdInput}
                  autoCapitalize="none"
                  placeholder="xxxx.apps.googleusercontent.com"
                  placeholderTextColor={theme.placeholder}
                />

                <View style={styles.modalActions}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={() => setServerModal(false)}>
                    <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Close</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.saveBtn, { backgroundColor: theme.accent }]}
                    onPress={async () => {
                      await handleSaveGoogleClientId();
                      await handleSaveServer();
                    }}
                  >
                    <Text style={{ color: '#fff', fontWeight: '600' }}>Save All</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  brandBox: { alignItems: 'center', marginBottom: 20 },
  title3dWrap: { position: 'relative', marginTop: 10 },
  titleShadow: {
    position: 'absolute',
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: -0.8,
    transform: [{ translateX: 2 }, { translateY: 2 }],
    opacity: 0.28,
  },
  title: { fontSize: 34, fontWeight: '900', letterSpacing: -0.8 },
  taglinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 10,
  },
  tagline: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  landingShowcase: { gap: 12 },
  pillGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 6 },
  featureTile: {
    width: '48%',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  tileIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  tileTitle: { fontSize: 14, fontWeight: '800' },
  tileSub: { fontSize: 11, marginTop: 2 },
  heroCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 14,
  },
  heroCtaText: { fontSize: 16, fontWeight: '800' },
  heroSecondaryBtn: {
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  card: { borderRadius: 18, padding: 20, borderWidth: 1 },
  segmentWrap: { flexDirection: 'row', borderRadius: 10, padding: 3, marginBottom: 18 },
  segmentBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  segmentText: { fontWeight: '700', fontSize: 13 },
  fieldLabel: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    borderWidth: 1,
    marginBottom: 14,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  passwordInput: { flex: 1, paddingVertical: 11, fontSize: 15 },
  primaryBtn: { borderRadius: 11, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  primaryBtnText: { fontWeight: '700', fontSize: 15 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 14 },
  orLine: { flex: 1, height: 1 },
  orText: { fontSize: 11, fontWeight: '700' },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 11,
    paddingVertical: 12,
    borderWidth: 1,
  },
  googleBtnText: { fontWeight: '700', fontSize: 14 },
  serverLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 18 },
  serverLinkText: { fontSize: 12 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { borderRadius: 16, padding: 20 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  googleHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  modalTitle: { fontSize: 17, fontWeight: '700', marginBottom: 4 },
  modalDesc: { fontSize: 13, marginBottom: 14 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 14 },
  saveBtn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 10 },
});
