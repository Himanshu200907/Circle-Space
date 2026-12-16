// HINGLISH SUMMARY (FE-A): App ki Login & Signup screen — Email/@username login, naya account banana, aur Continue with Google (jisme naye user se Name, Username, Birthdate aur Password set karwate hain).
// Screen khulte hi ye silent /api/health ping bhej kar Render server ko pehle hi jaga deti hai taaki login fast ho.

/**
 * @file LoginScreen.js
 * @description Onboarding overview, Email/Password sign-in/registration, and Google OAuth flows.
 *
 * Layer / Owner: Mobile Auth / Onboarding Screen (`src/screens/LoginScreen.js`).
 * Key Symbols:
 *   - `GoogleLogo`: Inline SVG Google "G" brand mark.
 *   - `LoginScreen`: Multi-mode screen (`overview` | `login` | `register`) with 3-tier Google OAuth support.
 *
 * Step-by-Step Auth Flow:
 *   1. On mount, fires a silent `/api/health` request to pre-warm Render before the user taps Sign In,
 *      loads saved Gmail fallback accounts from AsyncStorage, and starts the floating Polaroid animation.
 *   2. Users start on the `overview` landing view and switch to `register` ("Get Started") or `login`.
 *   3. Email/Password submit validates birthdate (for registration) and calls `login()` or `register()`.
 *   4. Google sign-in tries: (a) backend-hosted OAuth (`/api/auth/google/config` -> `/start`),
 *      (b) direct implicit browser OAuth if `EXPO_PUBLIC_GOOGLE_CLIENT_ID` is set, or
 *      (c) local Google-style account chooser fallback for college demos without OAuth credentials.
 *   5. New Google sign-ups open `googleSignupModal` to collect username, birthdate, and password.
 */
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
  BackHandler,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiFetch } from '../api';
import { getGoogleClientId, getServerUrl, setServerUrl } from '../config';
import ScreenBackground from '../components/ScreenBackground';
import BrandLogo, { BrandWordmark } from '../components/BrandLogo';

// Completes any pending WebBrowser OAuth redirect session on app resume
WebBrowser.maybeCompleteAuthSession();
// AsyncStorage key caching up to 5 Gmail entries for the local fallback account chooser
const SAVED_GMAILS_KEY = 'circlespace_saved_gmails';

/** Multi-color SVG Google "G" icon used on OAuth buttons and sheet header. */
function GoogleLogo({ size = 18 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <Path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.04v3.14C3.05 21.14 7.21 24 12 24Z"
      />
      <Path
        fill="#FBBC05"
        d="M5.03 14.02c-.25-.73-.39-1.51-.39-2.32s.14-1.59.39-2.32V6.24H1.04C.38 7.56 0 9.04 0 11.7s.38 4.14 1.04 5.46l3.99-3.14Z"
      />
      <Path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.86 1.04 7.06l3.99 3.14c.98-2.94 3.73-5.45 6.97-5.45Z"
      />
    </Svg>
  );
}

/**
 * Onboarding and authentication screen supporting Overview landing page,
 * standard Login/Register, Google OAuth, and dev-only server URL configuration.
 */
export default function LoginScreen() {
  const { login, register, loginWithGoogle, completeGoogleSignup, loginWithToken } = useAuth();
  const { theme } = useTheme();
  // Active sub-view inside the single screen to avoid stack flicker
  const [screenMode, setScreenMode] = useState('overview'); // 'overview' | 'login' | 'register'
  // Standard login/register form state
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [birthday, setBirthday] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState(null);
  const [busy, setBusy] = useState(false);

  // Complete profile step after "Sign up with Google"
  const [googleSignupModal, setGoogleSignupModal] = useState(false);
  const [pendingGoogleToken, setPendingGoogleToken] = useState('');
  const [gSignupName, setGSignupName] = useState('');
  const [gSignupUsername, setGSignupUsername] = useState('');
  const [gSignupBirthday, setGSignupBirthday] = useState('');
  const [gSignupPassword, setGSignupPassword] = useState('');

  // Fallback Google Account Chooser (only used when Google Cloud Client ID isn't configured)
  const [googleModal, setGoogleModal] = useState(false);
  const [savedGmails, setSavedGmails] = useState([]);
  const [showAddGoogleForm, setShowAddGoogleForm] = useState(false);
  const [googleName, setGoogleName] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');
  // Dev-only server URL override modal state
  const [serverModal, setServerModal] = useState(false);
  const [serverInput, setServerInput] = useState(getServerUrl());

  // Continuous vertical float animation for the overview Polaroid stage
  const floatAnim = useRef(new Animated.Value(0)).current;
  const isRegister = screenMode === 'register';

  // Mount effect: warm backend, load saved Gmail list, and start looping float animation
  useEffect(() => {
    // Pre-warm backend server immediately on Login screen so Render wakes up before user taps Sign In
    fetch(`${getServerUrl()}/api/health`).catch(() => {});

    AsyncStorage.getItem(SAVED_GMAILS_KEY).then((raw) => {
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          setSavedGmails(parsed);
          if (!parsed.length) setShowAddGoogleForm(true);
        } catch {
          setShowAddGoogleForm(true);
        }
      } else {
        setShowAddGoogleForm(true);
      }
    });

    Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, { toValue: -6, duration: 2400, useNativeDriver: true }),
        Animated.timing(floatAnim, { toValue: 0, duration: 2400, useNativeDriver: true }),
      ])
    ).start();
  }, [floatAnim]);

  // Let Android hardware/gesture Back return from login/register to Overview front page
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (googleModal) {
        setGoogleModal(false);
        return true;
      }
      if (screenMode !== 'overview') {
        setScreenMode('overview');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [screenMode, googleModal]);

  /** Persists a custom backend URL for local Wi-Fi testing (accessible in `__DEV__`). */
  async function handleSaveServer() {
    const updated = await setServerUrl(serverInput);
    setServerInput(updated);
    setServerModal(false);
    Alert.alert('Server Updated', `Connected to ${updated}`);
  }

  /** Submits email/password login or registration form after validating required birthdate. */
  async function handleSubmit() {
    try {
      setBusy(true);
      if (isRegister) {
        if (!birthday.trim()) {
          Alert.alert('Birthdate Required', 'Please enter your birthdate (e.g. 15/08/2005).');
          return;
        }
        await register(name, username, email, password, birthday);
      } else {
        await login(email, password);
      }
    } catch (err) {
      Alert.alert('Could not sign in', err.message);
    } finally {
      setBusy(false);
    }
  }

  /** Fetches the provisional Google user profile and opens the profile-completion sheet. */
  async function openGoogleSignupCompletion(jwtToken, fallbackName = '') {
    try {
      const me = await apiFetch('/api/auth/me', { token: jwtToken });
      setPendingGoogleToken(jwtToken);
      setGSignupName(me?.user?.name || fallbackName || '');
      setGSignupUsername(me?.user?.username || '');
      setGSignupBirthday(me?.user?.birthday || '');
      setGSignupPassword('');
      setGoogleSignupModal(true);
    } catch (err) {
      Alert.alert('Google Sign-Up Error', err.message);
    }
  }

  /** Saves username, birthdate, and local password for a newly registered Google user. */
  async function submitGoogleSignupCompletion() {
    if (!gSignupName.trim() || !gSignupUsername.trim() || !gSignupBirthday.trim() || !gSignupPassword) {
      Alert.alert('All Fields Required', 'Please enter your Full Name, Username, Birthdate, and Password.');
      return;
    }
    try {
      setBusy(true);
      await completeGoogleSignup(pendingGoogleToken, {
        name: gSignupName,
        username: gSignupUsername,
        birthday: gSignupBirthday,
        password: gSignupPassword,
      });
      setGoogleSignupModal(false);
    } catch (err) {
      Alert.alert('Could not complete sign up', err.message);
    } finally {
      setBusy(false);
    }
  }

  /** Caches up to 5 recently used Gmail accounts in AsyncStorage for the fallback chooser. */
  async function rememberGmail(gmail, displayName) {
    const clean = gmail.trim().toLowerCase();
    const updated = [
      { email: clean, name: displayName || clean.split('@')[0] },
      ...savedGmails.filter((g) => g.email !== clean),
    ].slice(0, 5);
    setSavedGmails(updated);
    setShowAddGoogleForm(false);
    await AsyncStorage.setItem(SAVED_GMAILS_KEY, JSON.stringify(updated));
  }

  /** Removes a saved Gmail entry from the local fallback chooser. */
  async function removeSavedGmail(emailToRemove) {
    const updated = savedGmails.filter((g) => g.email !== emailToRemove);
    setSavedGmails(updated);
    if (!updated.length) setShowAddGoogleForm(true);
    await AsyncStorage.setItem(SAVED_GMAILS_KEY, JSON.stringify(updated));
  }

  /**
   * Orchestrates Google sign-in / sign-up across 3 fallback tiers:
   *   1. Backend-configured OAuth (`/api/auth/google/config` -> `/start` WebBrowser session).
   *   2. Direct Google OAuth implicit flow if client ID is configured locally.
   *   3. Local Gmail chooser modal when no OAuth client ID is available.
   */
  async function handleGooglePress() {
    try {
      setBusy(true);
      // Tier 1: Server-driven Google OAuth flow
      const oauthCfg = await apiFetch('/api/auth/google/config').catch(() => null);
      if (oauthCfg?.enabled) {
        const redirectUri = AuthSession.makeRedirectUri({ path: 'auth' });
        const startUrl = `${getServerUrl()}/api/auth/google/start?app_redirect=${encodeURIComponent(
          redirectUri
        )}`;
        const result = await WebBrowser.openAuthSessionAsync(startUrl, redirectUri);
        if (result.type === 'success' && result.url) {
          const match = result.url.match(/[?&]token=([^&]+)/);
          if (match?.[1]) {
            const jwtToken = decodeURIComponent(match[1]);
            if (isRegister) {
              await openGoogleSignupCompletion(jwtToken);
            } else {
              await loginWithToken(jwtToken);
            }
            return;
          }
        }
        // Warn developer when OAuth callback points to localhost over Wi-Fi without adb reverse
        if (result.type === 'dismiss' && oauthCfg.callbackNeedsLocalhost) {
          Alert.alert(
            'Google Callback Blocked on Wi-Fi',
            'Google redirected to localhost:4000 after account selection, which the phone cannot reach over Wi-Fi unless USB is connected with:\n\nadb reverse tcp:4000 tcp:4000'
          );
          return;
        }
        if (result.type === 'cancel' || result.type === 'dismiss') {
          return;
        }
      }

      // Tier 2: Client-side Google OAuth using EXPO_PUBLIC_GOOGLE_CLIENT_ID
      const clientId = getGoogleClientId();
      if (!clientId) {
        // Tier 3: Open local Gmail account chooser fallback
        setShowAddGoogleForm(savedGmails.length === 0);
        setGoogleModal(true);
        return;
      }

      const redirectUri = AuthSession.makeRedirectUri({ path: 'auth' });
      const authUrl =
        `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&response_type=token&scope=${encodeURIComponent('profile email')}&prompt=select_account`;

      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);
      if (result.type === 'success' && result.url) {
        const match = result.url.match(/access_token=([^&]+)/);
        if (match?.[1]) {
          const accessToken = decodeURIComponent(match[1]);
          const userInfoRes = await fetch('https://www.googleapis.com/userinfo/v2/me', {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          const profile = await userInfoRes.json();
          if (profile.email) {
            if (isRegister) {
              const gRes = await apiFetch('/api/auth/google', {
                method: 'POST',
                body: {
                  email: profile.email,
                  name: profile.name || '',
                  avatarUrl: profile.picture || '',
                  accessToken,
                },
              });
              await openGoogleSignupCompletion(gRes.token, profile.name || '');
            } else {
              await loginWithGoogle(profile.email, profile.name || '', profile.picture || '', accessToken);
            }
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

  /** Completes login or sign-up using an account selected from the fallback Gmail chooser. */
  async function signInGmailAccount(targetEmail, targetName) {
    if (!targetEmail.trim() || !targetEmail.includes('@')) {
      Alert.alert('Valid Gmail Required', 'Please enter a valid Google email address.');
      return;
    }
    try {
      setBusy(true);
      await rememberGmail(targetEmail, targetName);
      if (isRegister) {
        const gRes = await apiFetch('/api/auth/google', {
          method: 'POST',
          body: { email: targetEmail, name: targetName, avatarUrl: '' },
        });
        setGoogleModal(false);
        await openGoogleSignupCompletion(gRes.token, targetName);
      } else {
        await loginWithGoogle(targetEmail, targetName, '');
        setGoogleModal(false);
      }
    } catch (err) {
      Alert.alert('Google Sign-In Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  // Returns accent border color when the given input field has focus
  const inputBorder = (field) => (focusedField === field ? theme.accent : theme.border);

  return (
    <ScreenBackground>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            {screenMode === 'overview' ? (
              /* Clean Modern Overview Front Page (No 4 AI cards, No Server/OAuth footer) */
              <View style={styles.overviewWrap}>
                <View style={styles.topBrandRow}>
                  <BrandLogo size={50} />
                  <BrandWordmark />
                  {__DEV__ && (
                    <TouchableOpacity
                      onPress={() => {
                        setServerInput(getServerUrl());
                        setServerModal(true);
                      }}
                      style={[styles.serverChipBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
                    >
                      <Ionicons name="server-outline" size={14} color={theme.textMuted} />
                    </TouchableOpacity>
                  )}
                </View>

                <View style={styles.heroBlock}>
                  <View style={[styles.eyebrowPill, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}>
                    <Ionicons name="sparkles" size={12} color={theme.accent} />
                    <Text style={{ color: theme.accentText, fontSize: 10, fontWeight: '800', letterSpacing: 1 }}>
                      PRIVATE CIRCLES · 24H STORIES · LIVE VIBES
                    </Text>
                  </View>
                  <Text style={[styles.heroHeadline, { color: theme.ink }]}>
                    Create{' '}
                    <Text style={{ color: theme.accent, fontFamily: 'PlayfairDisplay_700Bold_Italic' }}>memories</Text>
                    {'\n'}with us and{'\n'}your friends.
                  </Text>
                  <Text style={[styles.heroSub, { color: theme.textMuted }]}>
                    Private spaces for your school, college, and close circle — share stories, music posts, and group plans.
                  </Text>
                </View>

                {/* Floating Designer Polaroid & Vinyl Stage */}
                <Animated.View style={[styles.filmStage, { transform: [{ translateY: floatAnim }] }]}>
                  <View
                    style={[
                      styles.orbitGlow,
                      { borderColor: theme.accent, backgroundColor: theme.accentSoft },
                    ]}
                  />
                  <View
                    style={[
                      styles.filmBack,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={[styles.filmPhotoBack, { backgroundColor: theme.warningSoft }]}>
                      <Ionicons name="musical-notes" size={24} color={theme.warning} />
                      <View style={styles.miniWaveRow}>
                        {[10, 18, 12, 22, 15, 20, 11].map((h, i) => (
                          <View
                            key={i}
                            style={{ width: 3, height: h, borderRadius: 2, backgroundColor: theme.warning }}
                          />
                        ))}
                      </View>
                    </View>
                    <Text style={{ color: theme.textMuted, fontSize: 10, fontFamily: 'Caveat_700Bold', marginTop: 6 }}>
                      night vibes ♪
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.filmFront,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={[styles.filmPhotoFront, { backgroundColor: theme.accentSoft }]}>
                      <View style={[styles.miniCameraBadge, { backgroundColor: theme.accent }]}>
                        <Ionicons name="camera" size={24} color="#fff" />
                      </View>
                      <Text style={{ color: theme.accentText, fontFamily: 'DancingScript_700Bold', fontSize: 20, marginTop: 6 }}>
                        Golden Hour
                      </Text>
                    </View>
                    <View style={styles.filmCaptionRow}>
                      <Text style={{ color: theme.ink, fontSize: 13, fontFamily: 'Caveat_700Bold' }}>
                        close circle • memories
                      </Text>
                      <Ionicons name="heart" size={14} color={theme.accent} />
                    </View>
                  </View>
                </Animated.View>

                {/* Overview Primary & Secondary CTAs */}
                <View style={styles.overviewActions}>
                  <TouchableOpacity
                    style={[styles.continueBtn, { backgroundColor: theme.primary }]}
                    activeOpacity={0.85}
                    onPress={() => setScreenMode('register')}
                  >
                    <Text style={[styles.continueBtnText, { color: theme.primaryText || '#fff' }]}>
                      Get Started
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.secondaryPillBtn,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                    activeOpacity={0.8}
                    onPress={() => setScreenMode('login')}
                  >
                    <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '700' }}>
                      I already have an account
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              /* Lovable-Style Login / Create Account View with Clear Back to Overview */
              <View style={styles.authContainer}>
                <TouchableOpacity
                  onPress={() => setScreenMode('overview')}
                  style={[
                    styles.backPillBtn,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Ionicons name="arrow-back" size={17} color={theme.ink} />
                  <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '600' }}>
                    Overview
                  </Text>
                </TouchableOpacity>

                <View style={styles.authBrandRow}>
                  <BrandLogo size={42} />
                  <BrandWordmark compact />
                </View>

                <Text style={[styles.pageTitle, { color: theme.ink }]}>
                  {isRegister ? 'Create your account' : 'Log in'}
                </Text>

                <TouchableOpacity
                  style={[
                    styles.googlePillBtn,
                    { backgroundColor: theme.surface, borderColor: theme.accent },
                  ]}
                  activeOpacity={0.8}
                  onPress={handleGooglePress}
                  disabled={busy}
                >
                  <View style={styles.googleIconWrap}>
                    <GoogleLogo size={18} />
                  </View>
                  <Text style={[styles.googlePillText, { color: theme.ink }]}>
                    {isRegister ? 'Sign up with Google' : 'Continue with Google'}
                  </Text>
                </TouchableOpacity>

                <View style={styles.orRow}>
                  <View style={[styles.orLine, { backgroundColor: theme.border }]} />
                  <Text style={[styles.orText, { color: theme.textMuted }]}>OR</Text>
                  <View style={[styles.orLine, { backgroundColor: theme.border }]} />
                </View>

                {isRegister && (
                  <>
                    <Text style={[styles.fieldLabel, { color: theme.ink }]}>Full Name</Text>
                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: theme.surface,
                          color: theme.ink,
                          borderColor: inputBorder('name'),
                        },
                      ]}
                      placeholder="Himanshu Verma"
                      placeholderTextColor={theme.placeholder}
                      value={name}
                      onChangeText={setName}
                      onFocus={() => setFocusedField('name')}
                      onBlur={() => setFocusedField(null)}
                    />

                    <Text style={[styles.fieldLabel, { color: theme.ink }]}>Username</Text>
                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: theme.surface,
                          color: theme.ink,
                          borderColor: inputBorder('username'),
                        },
                      ]}
                      placeholder="himanshu_07"
                      placeholderTextColor={theme.placeholder}
                      autoCapitalize="none"
                      value={username}
                      onChangeText={setUsername}
                      onFocus={() => setFocusedField('username')}
                      onBlur={() => setFocusedField(null)}
                    />

                    <Text style={[styles.fieldLabel, { color: theme.ink }]}>Birthdate</Text>
                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: theme.surface,
                          color: theme.ink,
                          borderColor: inputBorder('birthday'),
                        },
                      ]}
                      placeholder="DD/MM/YYYY (e.g. 15/08/2005)"
                      placeholderTextColor={theme.placeholder}
                      value={birthday}
                      onChangeText={setBirthday}
                      onFocus={() => setFocusedField('birthday')}
                      onBlur={() => setFocusedField(null)}
                    />
                  </>
                )}

                <Text style={[styles.fieldLabel, { color: theme.ink }]}>
                  {isRegister ? 'Email' : 'Email or username'}
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    {
                      backgroundColor: theme.surface,
                      color: theme.ink,
                      borderColor: inputBorder('email'),
                    },
                  ]}
                  placeholder={isRegister ? 'you@college.edu' : 'Email or username'}
                  placeholderTextColor={theme.placeholder}
                  autoCapitalize="none"
                  keyboardType={isRegister ? 'email-address' : 'default'}
                  value={email}
                  onChangeText={setEmail}
                  onFocus={() => setFocusedField('email')}
                  onBlur={() => setFocusedField(null)}
                />

                <Text style={[styles.fieldLabel, { color: theme.ink }]}>Password</Text>
                <View
                  style={[
                    styles.passwordWrap,
                    {
                      backgroundColor: theme.surface,
                      borderColor: inputBorder('password'),
                    },
                  ]}
                >
                  <TextInput
                    style={[styles.passwordInput, { color: theme.ink }]}
                    placeholder="Password"
                    placeholderTextColor={theme.placeholder}
                    secureTextEntry={!showPassword}
                    value={password}
                    onChangeText={setPassword}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField(null)}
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
                    styles.continueBtn,
                    { backgroundColor: theme.primary },
                    busy && { opacity: 0.65 },
                  ]}
                  activeOpacity={0.85}
                  onPress={handleSubmit}
                  disabled={busy}
                >
                  <Text style={[styles.continueBtnText, { color: theme.primaryText || '#fff' }]}>
                    {busy ? 'Please wait...' : isRegister ? 'Create account' : 'Continue'}
                  </Text>
                </TouchableOpacity>

                <View style={styles.footerRow}>
                  <Text style={{ color: theme.textMuted, fontSize: 13 }}>
                    {isRegister ? 'Already have an account? ' : "Don't have an account? "}
                  </Text>
                  <TouchableOpacity onPress={() => setScreenMode(isRegister ? 'login' : 'register')}>
                    <Text style={[styles.footerLink, { color: theme.ink }]}>
                      {isRegister ? 'Log in' : 'Create your account'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>

          {/* Complete Profile Modal after Sign Up with Google */}
          <Modal visible={googleSignupModal} transparent animationType="slide" onRequestClose={() => setGoogleSignupModal(false)}>
            <KeyboardAvoidingView
              style={styles.sheetBackdrop}
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
              <ScrollView
                contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end' }}
                keyboardShouldPersistTaps="handled"
              >
                <View style={[styles.gChooserCard, { backgroundColor: theme.surface, borderColor: theme.border, padding: 22, paddingBottom: 30 }]}>
                <Text style={{ color: theme.ink, fontSize: 20, fontWeight: '800', marginBottom: 4 }}>
                  Complete Your Sign Up
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 14 }}>
                  Set your Full Name, Username, Birthdate, and Password before entering FriendSpace.
                </Text>
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="Full Name"
                  placeholderTextColor={theme.placeholder}
                  value={gSignupName}
                  onChangeText={setGSignupName}
                />
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="Username (e.g. himanshu_07)"
                  placeholderTextColor={theme.placeholder}
                  autoCapitalize="none"
                  value={gSignupUsername}
                  onChangeText={setGSignupUsername}
                />
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="Birthdate (DD/MM/YYYY)"
                  placeholderTextColor={theme.placeholder}
                  value={gSignupBirthday}
                  onChangeText={setGSignupBirthday}
                />
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="Create Password"
                  placeholderTextColor={theme.placeholder}
                  secureTextEntry
                  value={gSignupPassword}
                  onChangeText={setGSignupPassword}
                />
                <View style={styles.modalActions}>
                  <TouchableOpacity onPress={() => setGoogleSignupModal(false)} style={styles.cancelBtn}>
                    <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={submitGoogleSignupCompletion}
                    style={[styles.saveBtn, { backgroundColor: theme.primary }]}
                    disabled={busy}
                  >
                    <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>
                      {busy ? 'Saving...' : 'Finish Sign Up'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
              </ScrollView>
            </KeyboardAvoidingView>
          </Modal>

          {/* Server URL Config Modal (handy for standalone APK on different Wi-Fi IPs) */}
          <Modal visible={serverModal} transparent animationType="fade" onRequestClose={() => setServerModal(false)}>
            <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 22 }}>
              <View style={{ borderRadius: 18, padding: 20, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }}>
                <Text style={{ color: theme.ink, fontSize: 17, fontWeight: '800', marginBottom: 6 }}>
                  Backend Server URL
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 12, lineHeight: 17 }}>
                  Enter your laptop IP URL (e.g. http://192.168.1.10:4000) when using standalone APK on Wi-Fi.
                </Text>
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="http://192.168.1.10:4000"
                  placeholderTextColor={theme.placeholder}
                  autoCapitalize="none"
                  value={serverInput}
                  onChangeText={setServerInput}
                />
                <View style={styles.modalActions}>
                  <TouchableOpacity onPress={() => setServerModal(false)} style={styles.cancelBtn}>
                    <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleSaveServer} style={[styles.saveBtn, { backgroundColor: theme.primary }]}>
                    <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Save</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>

          {/* Google-Style Account Chooser Sheet (fallback when Google Cloud Client ID is empty) */}
          <Modal visible={googleModal} transparent animationType="slide">
            <View style={styles.sheetBackdrop}>
              <View style={[styles.gChooserCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={[styles.gTopBar, { borderBottomColor: theme.border }]}>
                  <GoogleLogo size={18} />
                  <Text style={{ color: theme.inkSoft, fontSize: 13, fontWeight: '600' }}>
                    Sign in with Google
                  </Text>
                  <TouchableOpacity onPress={() => setGoogleModal(false)} style={{ marginLeft: 'auto', padding: 4 }}>
                    <Ionicons name="close" size={20} color={theme.textMuted} />
                  </TouchableOpacity>
                </View>

                <View style={styles.gBody}>
                  <BrandLogo size={38} />
                  <Text style={[styles.gTitle, { color: theme.ink }]}>Choose an account</Text>
                  <Text style={{ color: theme.textMuted, fontSize: 13, marginTop: 2, marginBottom: 14 }}>
                    to continue to <Text style={{ color: theme.accentText, fontWeight: '700' }}>FriendSpace</Text>
                  </Text>

                  {savedGmails.map((g, idx) => {
                    const colors = ['#E05A2B', '#6366F1', '#0D9488', '#D97706', '#EC4899'];
                    const dotColor = colors[idx % colors.length];
                    return (
                      <View
                        key={g.email}
                        style={[styles.gAccountRow, { borderBottomColor: theme.border }]}
                      >
                        <TouchableOpacity
                          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14 }}
                          onPress={() => signInGmailAccount(g.email, g.name)}
                          disabled={busy}
                        >
                          <View style={[styles.gAvatar, { backgroundColor: dotColor }]}>
                            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>
                              {g.name[0].toUpperCase()}
                            </Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>{g.name}</Text>
                            <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 1 }}>{g.email}</Text>
                          </View>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => removeSavedGmail(g.email)} style={{ padding: 6 }}>
                          <Ionicons name="trash-outline" size={16} color={theme.textMuted} />
                        </TouchableOpacity>
                      </View>
                    );
                  })}

                  {!showAddGoogleForm ? (
                    <TouchableOpacity
                      style={[styles.gAccountRow, { borderBottomColor: 'transparent' }]}
                      onPress={() => setShowAddGoogleForm(true)}
                    >
                      <View style={[styles.gAvatar, { backgroundColor: theme.surfaceMuted }]}>
                        <Ionicons name="person-add-outline" size={17} color={theme.inkSoft} />
                      </View>
                      <Text style={{ color: theme.ink, fontWeight: '600', fontSize: 14 }}>
                        Use another account
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={{ marginTop: 8 }}>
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
                        placeholder="you@gmail.com"
                        placeholderTextColor={theme.placeholder}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        value={googleEmail}
                        onChangeText={setGoogleEmail}
                      />
                      <View style={styles.modalActions}>
                        <TouchableOpacity
                          style={styles.cancelBtn}
                          onPress={() => {
                            if (savedGmails.length > 0) setShowAddGoogleForm(false);
                            else setGoogleModal(false);
                          }}
                        >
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
                  )}

                  <Text style={{ color: theme.textMuted, fontSize: 11, marginTop: 14, lineHeight: 16 }}>
                    Live browser Google OAuth opens automatically once a Google Cloud Client ID is added to config.
                  </Text>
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
  scroll: { flexGrow: 1, paddingHorizontal: 24, paddingVertical: 22, justifyContent: 'center' },
  overviewWrap: { flex: 1, justifyContent: 'space-between', paddingVertical: 6 },
  topBrandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  serverChipBtn: { marginLeft: 'auto', padding: 9, borderRadius: 12, borderWidth: 1 },
  brandName: { fontSize: 21, fontWeight: '800', letterSpacing: -0.4 },
  heroBlock: { marginTop: 14 },
  eyebrowPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 10,
  },
  heroHeadline: { fontSize: 35, fontWeight: '900', lineHeight: 41, letterSpacing: -0.9 },
  heroSub: { fontSize: 14, lineHeight: 20, marginTop: 10, paddingRight: 10 },
  filmStage: { height: 210, alignItems: 'center', justifyContent: 'center', marginVertical: 8 },
  orbitGlow: {
    position: 'absolute',
    width: 190,
    height: 190,
    borderRadius: 95,
    borderWidth: 1,
    opacity: 0.35,
  },
  miniWaveRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 6 },
  miniCameraBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filmBack: {
    position: 'absolute',
    width: 158,
    padding: 9,
    borderRadius: 14,
    borderWidth: 1,
    transform: [{ translateX: 52 }, { translateY: -8 }, { rotate: '8deg' }],
    alignItems: 'center',
  },
  filmPhotoBack: { width: '100%', height: 98, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  filmFront: {
    width: 206,
    padding: 11,
    borderRadius: 16,
    borderWidth: 1,
    transform: [{ translateX: -18 }, { rotate: '-4deg' }],
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 7,
  },
  filmPhotoFront: { width: '100%', height: 120, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  filmCaptionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  overviewActions: { gap: 10, marginTop: 8 },
  secondaryPillBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    borderWidth: 1.2,
    alignItems: 'center',
  },
  authContainer: { width: '100%', maxWidth: 420, alignSelf: 'center', flex: 1, justifyContent: 'center' },
  backPillBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 18,
  },
  authBrandRow: { marginBottom: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pageTitle: { fontSize: 29, fontWeight: '800', letterSpacing: -0.7, marginBottom: 20 },
  googlePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1.3,
    paddingVertical: 14,
    paddingHorizontal: 16,
    position: 'relative',
  },
  googleIconWrap: { position: 'absolute', left: 16 },
  googlePillText: { fontSize: 15, fontWeight: '600' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 18 },
  orLine: { flex: 1, height: 1 },
  orText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  fieldLabel: { fontSize: 13, fontWeight: '600', marginBottom: 7 },
  input: {
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    borderWidth: 1.2,
    marginBottom: 14,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    paddingHorizontal: 14,
    borderWidth: 1.2,
    marginBottom: 18,
  },
  passwordInput: { flex: 1, paddingVertical: 13, fontSize: 15 },
  continueBtn: {
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
  },
  continueBtnText: { fontWeight: '700', fontSize: 15 },
  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 20 },
  footerLink: { fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  gChooserCard: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  gTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  gBody: { padding: 22 },
  gTitle: { fontSize: 22, fontWeight: '700', marginTop: 12 },
  gAccountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  gAvatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 14 },
  saveBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10 },
});
