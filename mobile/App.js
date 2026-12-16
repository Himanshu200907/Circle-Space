// HINGLISH SUMMARY (FE-A): Ye poori mobile app ka entry point hai — app khulte hi 16 designer Google Fonts load karta hai aur Login vs MainTabs (Home, Camera, Messages badge, Profile) dikhata hai.
// Isme Stack screens (DirectChat, GroupDetail, CreateGroup) aur global "Dive Into Old Memories" game invite banner bhi mounted rehta hai.

/**
 * @file App.js
 * @description Root entry point for the FriendSpace mobile application.
 *
 * Layer / Owner: Mobile App Shell & Navigation Root (React Native / Expo).
 * Key Symbols:
 *   - `MainTabs`: Bottom tab navigator (Home, Camera, Messages, Profile).
 *   - `RootNavigator`: Auth-gated stack navigator + global live game invite modal.
 *   - `App`: Top-level provider tree (`SafeAreaProvider` -> `ThemeProvider` -> `AuthProvider`) and custom font loader.
 *
 * Step-by-Step Boot & Navigation Flow:
 *   1. `App` loads all Google font families used by the story/post text editor via `useFonts`.
 *   2. `ThemeProvider` and `AuthProvider` hydrate saved theme preference and JWT session from AsyncStorage.
 *   3. While `AuthProvider` verifies `/api/auth/me`, `RootNavigator` displays a branded splash screen;
 *      if the server takes >3.5s (e.g., Render cold start), a "Switch Account / Back to Login" escape hatch appears.
 *   4. Once resolved, unauthenticated users see `LoginScreen`; authenticated users enter `MainTabs`
 *      and stack routes (`GroupDetail`, `DirectChat`, `CreateGroup`), plus an overlay modal for live game invites.
 */
import React from 'react';
import { ActivityIndicator, Modal, Text, TouchableOpacity, View } from 'react-native';
import {
  NavigationContainer,
  DefaultTheme,
  DarkTheme,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { GreatVibes_400Regular } from '@expo-google-fonts/great-vibes';
import { DancingScript_700Bold } from '@expo-google-fonts/dancing-script';
import { Pacifico_400Regular } from '@expo-google-fonts/pacifico';
import { Sacramento_400Regular } from '@expo-google-fonts/sacramento';
import { BebasNeue_400Regular } from '@expo-google-fonts/bebas-neue';
import { Anton_400Regular } from '@expo-google-fonts/anton';
import {
  PlayfairDisplay_700Bold_Italic,
  PlayfairDisplay_900Black,
} from '@expo-google-fonts/playfair-display';
import { Cinzel_800ExtraBold } from '@expo-google-fonts/cinzel';
import { Bangers_400Regular } from '@expo-google-fonts/bangers';
import { Caveat_700Bold } from '@expo-google-fonts/caveat';
import { SpaceMono_700Bold } from '@expo-google-fonts/space-mono';
import { Righteous_400Regular } from '@expo-google-fonts/righteous';
import { Lobster_400Regular } from '@expo-google-fonts/lobster';
import { Orbitron_800ExtraBold } from '@expo-google-fonts/orbitron';
import { IndieFlower_400Regular } from '@expo-google-fonts/indie-flower';
import { PressStart2P_400Regular } from '@expo-google-fonts/press-start-2p';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import BrandLogo, { BrandWordmark } from './src/components/BrandLogo';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import CameraScreen from './src/screens/CameraScreen';
import ChatsScreen from './src/screens/ChatsScreen';
import DirectChatScreen from './src/screens/DirectChatScreen';
import CreateGroupScreen from './src/screens/CreateGroupScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import GroupDetailScreen from './src/screens/GroupDetailScreen';

// Root stack navigator (handles Auth vs MainTabs + pushed detail screens) and bottom tab navigator
const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

/**
 * Renders the authenticated bottom tab bar (`Home`, `Camera`, `Messages`, `Profile`)
 * with dynamic theme styling, safe-area bottom padding, and unread message badge.
 */
function MainTabs() {
  const { theme } = useTheme();
  const { unreadChatCount } = useAuth();
  const insets = useSafeAreaInsets();
  // Ensure at least 16px bottom clearance on devices without a gesture bar inset
  const bottomSpace = Math.max(insets.bottom, 16);

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerStyle: {
          backgroundColor: theme.surface,
          elevation: 0,
          shadowOpacity: 0,
          borderBottomWidth: 1,
          borderBottomColor: theme.border,
        },
        headerTitleStyle: {
          fontWeight: '700',
          fontSize: 18,
          color: theme.ink,
        },
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          borderTopWidth: 1,
          height: 58 + bottomSpace,
          paddingBottom: bottomSpace,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.textMuted,
        // Map each tab route to filled (active) or outlined (inactive) Ionicons
        tabBarIcon: ({ focused, color }) => {
          const icons = {
            Home: focused ? 'home' : 'home-outline',
            Camera: focused ? 'camera' : 'camera-outline',
            Messages: focused ? 'chatbubbles' : 'chatbubbles-outline',
            Profile: focused ? 'person-circle' : 'person-circle-outline',
          };
          return <Ionicons name={icons[route.name] || 'ellipse'} size={22} color={color} />;
        },
      })}
    >
      {/* Social feed + 24h stories */}
      <Tab.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
      {/* Retro camera, filters, music & story/post publisher */}
      <Tab.Screen name="Camera" component={CameraScreen} options={{ headerShown: false }} />
      {/* Direct messages, group chats & friend requests */}
      <Tab.Screen
        name="Messages"
        component={ChatsScreen}
        options={{
          title: 'Messages',
          tabBarBadge: unreadChatCount > 0 ? unreadChatCount : undefined,
          tabBarBadgeStyle: { backgroundColor: theme.accent, color: '#fff', fontSize: 10 },
        }}
      />
      {/* Personal profile grid, theme picker, Pro upgrade & settings */}
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ headerShown: false }} />
    </Tab.Navigator>
  );
}

// Imperative navigation ref so modals outside screen props can navigate directly
const navigationRef = createNavigationContainerRef();

/**
 * Auth-aware root navigator managing splash/cold-start recovery, login vs main app stack,
 * and the global real-time "Dive into Old Memories" game invitation modal.
 */
function RootNavigator() {
  const { user, loading, logout, pendingGameInvite, clearPendingGameInvite } = useAuth();
  const { theme } = useTheme();
  // Becomes true after 3.5s of loading to inform the user of server wake-up and offer logout escape
  const [slowBoot, setSlowBoot] = React.useState(false);

  // Trigger cold-start recovery UI if initial session hydration exceeds 3.5 seconds
  React.useEffect(() => {
    if (!loading) {
      setSlowBoot(false);
      return undefined;
    }
    const timer = setTimeout(() => setSlowBoot(true), 3500);
    return () => clearTimeout(timer);
  }, [loading]);

  // Adapt React Navigation's theme object to match the active custom ThemeContext palette
  const navTheme = {
    ...(theme.isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(theme.isDark ? DarkTheme.colors : DefaultTheme.colors),
      background: theme.bg,
      card: theme.surface,
      text: theme.ink,
      border: theme.border,
      primary: theme.accent,
    },
  };

  if (loading) {
    return (
      /* Branded boot splash while AsyncStorage + /api/auth/me verify the cached session */
      <View style={{ flex: 1, backgroundColor: theme.bg, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BrandLogo size={48} />
          <BrandWordmark />
        </View>
        <ActivityIndicator size="large" color={theme.accent} style={{ marginTop: 8 }} />
        {slowBoot && (
          /* Cold-start recovery prompt with 1-tap logout to unblock stuck sessions */
          <View style={{ alignItems: 'center', gap: 10, marginTop: 8 }}>
            <Text style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center' }}>
              Waking up server &amp; verifying session…
            </Text>
            <TouchableOpacity
              onPress={logout}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 9,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: theme.border,
                backgroundColor: theme.surface,
              }}
            >
              <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>
                Switch Account / Back to Login
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  }

  /**
   * Accepts an incoming live memory-game invite and deep-links straight into the host group.
   */
  function handleAcceptGameInvite() {
    const inv = pendingGameInvite;
    clearPendingGameInvite();
    if (!inv?.groupId) return;
    if (navigationRef.isReady()) {
      navigationRef.navigate('GroupDetail', {
        groupId: inv.groupId,
        groupName: inv.groupName || 'Group',
        autoJoinMemoryGame: true,
      });
    }
  }

  return (
    <>
      {/* Primary Navigation Container */}
      <NavigationContainer ref={navigationRef} theme={navTheme}>
        <StatusBar style={theme.isDark ? 'light' : 'dark'} />
        <Stack.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: theme.surface },
            headerShadowVisible: false,
            headerTintColor: theme.ink,
            headerTitleStyle: { fontWeight: '700', fontSize: 17 },
            headerBackTitleVisible: false,
          }}
        >
          {user ? (
            /* Authenticated Application Stack */
            <>
              <Stack.Screen name="MainTabs" component={MainTabs} options={{ headerShown: false }} />
              <Stack.Screen name="GroupDetail" component={GroupDetailScreen} options={{ headerShown: false }} />
              <Stack.Screen name="DirectChat" component={DirectChatScreen} />
              <Stack.Screen name="CreateGroup" component={CreateGroupScreen} options={{ title: 'New Group' }} />
            </>
          ) : (
            /* Unauthenticated Onboarding / Auth Screen */
            <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
          )}
        </Stack.Navigator>
      </NavigationContainer>

      {/* Global Live Memory-Game Invitation Modal (triggered via Socket.IO `memory_game_invite`) */}
      <Modal
        visible={Boolean(user && pendingGameInvite)}
        transparent
        animationType="fade"
        onRequestClose={clearPendingGameInvite}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 24,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 360,
              borderRadius: 24,
              backgroundColor: theme.surface,
              borderWidth: 1,
              borderColor: theme.border,
              padding: 22,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  backgroundColor: theme.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 22 }}>🎲</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.accent, fontSize: 11, fontWeight: '800', letterSpacing: 0.7 }}>
                  LIVE GAME INVITATION
                </Text>
                <Text style={{ color: theme.ink, fontSize: 18, fontWeight: '900' }}>
                  {pendingGameInvite?.gameName || 'Dive into Old Memories'}
                </Text>
              </View>
            </View>

            <Text style={{ color: theme.textMuted, fontSize: 14, lineHeight: 20 }}>
              <Text style={{ color: theme.ink, fontWeight: '800' }}>
                {pendingGameInvite?.hostName || 'A friend'}
              </Text>{' '}
              started a live rewind session in{' '}
              <Text style={{ color: theme.ink, fontWeight: '800' }}>
                {pendingGameInvite?.groupName || 'your group'}
              </Text>
              . Join to watch dice-rolled memories, chat, and talk live!
            </Text>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
              <TouchableOpacity
                onPress={clearPendingGameInvite}
                style={{
                  flex: 1,
                  paddingVertical: 13,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: theme.border,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: theme.textMuted, fontWeight: '700' }}>Dismiss</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleAcceptGameInvite}
                style={{
                  flex: 1.5,
                  paddingVertical: 13,
                  borderRadius: 14,
                  backgroundColor: theme.accent,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>Accept & Join Live</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

/**
 * Root exported component: preloads custom creative fonts and wraps the app
 * in SafeArea, Theme, and Auth context providers.
 */
export default function App() {
  // Load bundled Google fonts asynchronously for story text overlays & creative headers
  useFonts({
    GreatVibes_400Regular,
    DancingScript_700Bold,
    Pacifico_400Regular,
    Sacramento_400Regular,
    BebasNeue_400Regular,
    Anton_400Regular,
    PlayfairDisplay_700Bold_Italic,
    PlayfairDisplay_900Black,
    Cinzel_800ExtraBold,
    Bangers_400Regular,
    Caveat_700Bold,
    SpaceMono_700Bold,
    Righteous_400Regular,
    Lobster_400Regular,
    Orbitron_800ExtraBold,
    IndieFlower_400Regular,
    PressStart2P_400Regular,
  });

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <RootNavigator />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
