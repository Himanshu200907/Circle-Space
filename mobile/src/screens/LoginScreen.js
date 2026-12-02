import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  Animated,
  Alert,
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

  // Google account picker sheet (when Client ID isn't configured yet)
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
        Animated.timing(floatAnim, { toValue: -6, duration: 2400, useNativeDriver: true }),
        Animated.timing(floatAnim, { toValue: 0, duration: 2400, useNativeDriver: true }),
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
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {!showAuthCard ? (
              /* Fresh Editorial Landing Page (No 4 AI cards, No bottom Server link) */
              <View style={styles.landingPage}>
                <View style={styles.topBrandRow}>
                  <BrandLogo size={42} />
                  <Text style={[styles.brandTitle, { color: theme.ink }]}>CircleSpace</Text>
                </View>

                <View style={styles.heroHeadlineBox}>
                  <Text style={[styles.heroHeadline, { color: theme.ink }]}>
                    Create{' '}
                    <Text style={{ color: theme.accent }}>memories</Text>
                    {'\n'}with us and{'\n'}your friends.
                  </Text>
                  <Text style={[styles.heroSub, { color: theme.textMuted }]}>
                    Keep your school, college, and close circles separate — share stories, retro photos, and plans.
                  </Text>
                </View>

                {/* Minimal Tilted Film / Polaroid Stack */}
                <Animated.View style={[styles.filmStage, { transform: [{ translateY: floatAnim }] }]}>
                  <View
                    style={[
                      styles.filmBack,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={[styles.filmPhotoBack, { backgroundColor: theme.warningSoft }]}>
                      <Ionicons name="sunny-outline" size={30} color={theme.warning} />
                    </View>
                    <Text style={{ color: theme.textMuted, fontSize: 10, fontWeight: '600', marginTop: 6 }}>
                      golden hour
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.filmFront,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={[styles.filmPhotoFront, { backgroundColor: theme.accentSoft }]}>
                      <Ionicons name="camera-outline" size={36} color={theme.accent} />
                    </View>
                    <View style={styles.filmCaptionRow}>
                      <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>
                        school • college • gang
                      </Text>
                      <Ionicons name="heart" size={14} color={theme.accent} />
                    </View>
                  </View>
                </Animated.View>

                <View style={styles.ctaStack}>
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
              </View>
            ) : (
              /* Clean Sign In / Sign Up View */
              <View style={styles.authContainer}>
                <TouchableOpacity onPress={() => setShowAuthCard(false)} style={styles.backBtn}>
                  <Ionicons name="arrow-back" size={22} color={theme.ink} />
                </TouchableOpacity>

                <View style={styles.authHeader}>
                  <BrandLogo size={46} />
                  <Text style={[styles.authTitle, { color: theme.ink }]}>
                    {isRegister ? 'Join CircleSpace' : 'Welcome back'}
                  </Text>
                  <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '600', marginTop: 2 }}>
                    Create memories with us and your friends
                  </Text>
                </View>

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
                </View>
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
  scroll: { flexGrow: 1, paddingHorizontal: 22, paddingVertical: 20, justifyContent: 'space-between' },
  landingPage: { flex: 1, justifyContent: 'space-between', paddingVertical: 10 },
  topBrandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandTitle: { fontSize: 22, fontWeight: '900', letterSpacing: -0.5 },
  heroHeadlineBox: { marginTop: 22 },
  heroHeadline: { fontSize: 38, fontWeight: '900', lineHeight: 44, letterSpacing: -1.1 },
  heroSub: { fontSize: 14, lineHeight: 21, marginTop: 12, paddingRight: 16 },
  filmStage: { height: 210, alignItems: 'center', justifyContent: 'center', marginVertical: 14 },
  filmBack: {
    position: 'absolute',
    width: 165,
    padding: 9,
    borderRadius: 14,
    borderWidth: 1,
    transform: [{ translateX: 54 }, { translateY: -10 }, { rotate: '8deg' }],
    alignItems: 'center',
  },
  filmPhotoBack: { width: '100%', height: 106, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  filmFront: {
    width: 212,
    padding: 11,
    borderRadius: 16,
    borderWidth: 1,
    transform: [{ translateX: -20 }, { rotate: '-4deg' }],
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 7,
  },
  filmPhotoFront: { width: '100%', height: 128, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  filmCaptionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 9 },
  ctaStack: { gap: 10, marginTop: 8 },
  heroCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 14,
  },
  heroCtaText: { fontSize: 16, fontWeight: '800' },
  heroSecondaryBtn: { paddingVertical: 14, borderRadius: 14, borderWidth: 1, alignItems: 'center' },
  authContainer: { flex: 1, justifyContent: 'center' },
  backBtn: { alignSelf: 'flex-start', padding: 6, marginBottom: 8 },
  authHeader: { alignItems: 'center', marginBottom: 18 },
  authTitle: { fontSize: 25, fontWeight: '800', marginTop: 10, letterSpacing: -0.4 },
  card: { borderRadius: 20, padding: 20, borderWidth: 1 },
  segmentWrap: { flexDirection: 'row', borderRadius: 10, padding: 3, marginBottom: 18 },
  segmentBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  segmentText: { fontWeight: '700', fontSize: 13 },
  fieldLabel: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, borderWidth: 1, marginBottom: 14 },
  passwordWrap: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, paddingHorizontal: 14, borderWidth: 1, marginBottom: 14 },
  passwordInput: { flex: 1, paddingVertical: 11, fontSize: 15 },
  primaryBtn: { borderRadius: 11, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  primaryBtnText: { fontWeight: '700', fontSize: 15 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 14 },
  orLine: { flex: 1, height: 1 },
  orText: { fontSize: 11, fontWeight: '700' },
  googleBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 11, paddingVertical: 12, borderWidth: 1 },
  googleBtnText: { fontWeight: '700', fontSize: 14 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 },
  googleHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  savedAccountRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
  gAvatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 14 },
  saveBtn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 10 },
});
