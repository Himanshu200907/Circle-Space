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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getGoogleClientId } from '../config';
import ScreenBackground from '../components/ScreenBackground';
import BrandLogo from '../components/BrandLogo';

WebBrowser.maybeCompleteAuthSession();
const SAVED_GMAILS_KEY = 'circlespace_saved_gmails';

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

  const [showAuthCard, setShowAuthCard] = useState(false);

  // Google account picker sheet
  const [googleModal, setGoogleModal] = useState(false);
  const [savedGmails, setSavedGmails] = useState([]);
  const [googleName, setGoogleName] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');

  const floatAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    AsyncStorage.getItem(SAVED_GMAILS_KEY).then((raw) => {
      if (raw) {
        try {
          setSavedGmails(JSON.parse(raw));
        } catch {
          // ignore
        }
      }
    });

    Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: -5, duration: 2200, useNativeDriver: true }),
        Animated.timing(floatAnim, { toValue: 0, duration: 2200, useNativeDriver: true }),
      ])
    ).start();
  }, [floatAnim]);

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

  async function rememberGmail(gmail, displayName) {
    const clean = gmail.trim().toLowerCase();
    const updated = [
      { email: clean, name: displayName || clean.split('@')[0] },
      ...savedGmails.filter((g) => g.email !== clean),
    ].slice(0, 4);
    setSavedGmails(updated);
    await AsyncStorage.setItem(SAVED_GMAILS_KEY, JSON.stringify(updated));
  }

  async function handleGooglePress() {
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
      Alert.alert('Google Sign-In Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function signInGmailAccount(targetEmail, targetName) {
    if (!targetEmail.trim() || !targetEmail.includes('@')) {
      Alert.alert('Valid Gmail Required', 'Please enter a valid Google email address.');
      return;
    }
    try {
      setBusy(true);
      await rememberGmail(targetEmail, targetName);
      await loginWithGoogle(targetEmail, targetName, '');
      setGoogleModal(false);
    } catch (err) {
      Alert.alert('Google Sign-In Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenBackground>
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {/* Clean Editorial Brand Header */}
            <View style={styles.brandBox}>
              <BrandLogo size={64} />
              <Text style={[styles.title, { color: theme.ink }]}>CircleSpace</Text>
              <Text style={[styles.tagline, { color: theme.accentText }]}>
                Create memories with us and your friends
              </Text>
            </View>

            {!showAuthCard ? (
              <View style={styles.landingWrap}>
                {/* Minimal Layered Polaroid Visual (Clean & Human-Designed) */}
                <Animated.View style={[styles.polaroidStage, { transform: [{ translateY: floatAnim }] }]}>
                  <View
                    style={[
                      styles.polaroidBack,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={[styles.polaroidArtBack, { backgroundColor: theme.warningSoft }]}>
                      <Ionicons name="sunny-outline" size={34} color={theme.warning} />
                    </View>
                    <Text style={[styles.polaroidCap, { color: theme.textMuted }]}>
                      weekend sunset
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.polaroidFront,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={[styles.polaroidArtFront, { backgroundColor: theme.accentSoft }]}>
                      <Ionicons name="people" size={38} color={theme.accent} />
                    </View>
                    <Text style={[styles.polaroidCapMain, { color: theme.ink }]}>
                      school • college • close friends
                    </Text>
                  </View>
                </Animated.View>

                <Text style={[styles.editorialDesc, { color: theme.textMuted }]}>
                  Private spaces, 24-hour stories, retro camera filters, and group hangouts — kept neatly in separate circles.
                </Text>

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
                  onPress={handleGooglePress}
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
                    ← Back
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>

          {/* Clean Google Account Picker Sheet */}
          <Modal visible={googleModal} transparent animationType="slide">
            <View style={styles.sheetBackdrop}>
              <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
                <View style={styles.googleHeader}>
                  <Ionicons name="logo-google" size={22} color="#DB4437" />
                  <Text style={[styles.modalTitle, { color: theme.ink, marginBottom: 0 }]}>
                    Choose an account
                  </Text>
                </View>
                <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 4, marginBottom: 14 }}>
                  to continue to CircleSpace
                </Text>

                {savedGmails.map((g) => (
                  <TouchableOpacity
                    key={g.email}
                    style={[styles.savedAccountRow, { borderColor: theme.border, backgroundColor: theme.surfaceMuted }]}
                    onPress={() => signInGmailAccount(g.email, g.name)}
                    disabled={busy}
                  >
                    <View style={[styles.gAvatar, { backgroundColor: theme.accent }]}>
                      <Text style={{ color: '#fff', fontWeight: '800' }}>{g.name[0].toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>{g.name}</Text>
                      <Text style={{ color: theme.textMuted, fontSize: 12 }}>{g.email}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={theme.textMuted} />
                  </TouchableOpacity>
                ))}

                <Text style={[styles.fieldLabel, { color: theme.inkSoft, marginTop: 6 }]}>
                  Use another Google account
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                  ]}
                  placeholder="Full Name"
                  placeholderTextColor={theme.placeholder}
                  value={googleName}
                  onChangeText={setGoogleName}
                />
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border },
                  ]}
                  placeholder="example@gmail.com"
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
                    onPress={() => signInGmailAccount(googleEmail, googleName)}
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
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 22 },
  brandBox: { alignItems: 'center', marginBottom: 24 },
  title: { fontSize: 32, fontWeight: '900', letterSpacing: -0.7, marginTop: 10 },
  tagline: { fontSize: 14, fontWeight: '700', marginTop: 4, textAlign: 'center' },
  landingWrap: { gap: 12 },
  polaroidStage: {
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  polaroidBack: {
    position: 'absolute',
    width: 175,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    transform: [{ translateX: 52 }, { translateY: -12 }, { rotate: '8deg' }],
    alignItems: 'center',
  },
  polaroidArtBack: { width: '100%', height: 112, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  polaroidFront: {
    width: 205,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    transform: [{ translateX: -24 }, { rotate: '-5deg' }],
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 6,
  },
  polaroidArtFront: { width: '100%', height: 132, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  polaroidCap: { fontSize: 11, fontWeight: '600', marginTop: 8 },
  polaroidCapMain: { fontSize: 12, fontWeight: '700', marginTop: 10, textAlign: 'center' },
  editorialDesc: { fontSize: 13, textAlign: 'center', lineHeight: 19, paddingHorizontal: 10, marginBottom: 6 },
  heroCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 13,
  },
  heroCtaText: { fontSize: 16, fontWeight: '800' },
  heroSecondaryBtn: {
    paddingVertical: 13,
    borderRadius: 13,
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
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 },
  googleHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  savedAccountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  gAvatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 14 },
  saveBtn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 10 },
});
