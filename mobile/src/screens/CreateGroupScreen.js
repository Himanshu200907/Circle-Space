// HINGLISH SUMMARY (FE-B): Naya Friend Group banane ki screen — group ka naam, description, category (College/Trip/Friends) aur friends select karke ek click me group create karti hai.

/**
 * @file CreateGroupScreen.js
 * @description Two-step wizard screen for creating a new FriendSpace group (Space Details -> Add Friends).
 * @layer Mobile Screen (mobile/src/screens)
 *
 * Key Symbols & API Calls:
 * - `CreateGroupScreen` (default): Stack screen enforcing Free-tier group limits (handling `err.upgradeRequired`).
 * - `loadFriends()`: Fetches `GET /api/friends` so only accepted friends are selectable during creation.
 * - `handleCreate()`: Calls `POST /api/groups` with `{ name, description, category, memberIds }`,
 *   optionally uploads cover avatar via `POST /api/groups/:id/avatar`, and replaces route with `GroupDetail`.
 *
 * User Flow:
 * Step 1: Pick optional cover photo, enter space name/description, choose category -> tap Next.
 * Step 2: Filter & toggle accepted friends -> tap Create (or Skip & Create) -> navigates into new group.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';

// Predefined group category tags shown as selectable chips in Step 1
const CATEGORIES = ['College', 'School', 'Trip', 'Project', 'Friends'];

/**
 * Two-step wizard for creating a group circle and inviting initial accepted friends.
 * @param {object} props
 * @param {object} props.navigation - React Navigation stack object.
 */
export default function CreateGroupScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  // Step 1 (Space Details) & Step 2 (Add Friends) form state
  const [step, setStep] = useState(1); // 1: Space Details, 2: Add Friends Page
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('College');
  const [coverAsset, setCoverAsset] = useState(null);

  // Accepted friends list, search filter, selected invitees, and submit lock
  const [friends, setFriends] = useState([]);
  const [friendSearch, setFriendSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [creating, setCreating] = useState(false);

  /**
   * Loads the current user's accepted friends so Step 2 only allows adding connected friends.
   */
  const loadFriends = useCallback(async () => {
    try {
      const data = await apiFetch('/api/friends', { token });
      setFriends(data.friends || []);
    } catch (err) {
      console.log('Load friends error:', err.message);
    }
  }, [token]);

  // Fetch friends list on mount
  useEffect(() => {
    loadFriends();
  }, [loadFriends]);

  // Keep native header title synced with current wizard step
  useEffect(() => {
    navigation.setOptions({
      title: step === 1 ? 'Create Space (1/2)' : 'Add Friends (2/2)',
    });
  }, [step, navigation]);

  /**
   * Opens gallery picker with 1:1 crop to choose an optional group cover icon.
   */
  async function pickCoverPhoto() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.65,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      setCoverAsset(res.assets[0]);
    }
  }

  /**
   * Toggles a friend's user ID in the initial group-member selection list.
   */
  function toggleFriend(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  /**
   * Validates that a non-empty Space Name was entered before advancing to Step 2.
   */
  function goToStep2() {
    if (!name.trim()) {
      Alert.alert('Space Name Required', 'Please enter a name for your group.');
      return;
    }
    setStep(2);
  }

  /**
   * Creates the group on the server, uploads the optional cover avatar, and navigates to `GroupDetail`.
   * Prompts upgrade to Pro if the user hits the Free-tier group creation limit (`err.upgradeRequired`).
   */
  async function handleCreate() {
    try {
      setCreating(true);
      const created = await apiFetch('/api/groups', {
        method: 'POST',
        token,
        body: {
          name,
          description,
          category,
          memberIds: selectedIds,
        },
      });

      if (coverAsset?.base64 && created.group?.id) {
        await apiFetch(`/api/groups/${created.group.id}/avatar`, {
          method: 'POST',
          token,
          body: { base64: coverAsset.base64 },
        });
      }

      navigation.replace('GroupDetail', {
        groupId: created.group.id,
        groupName: created.group.name,
      });
    } catch (err) {
      if (err.upgradeRequired) {
        Alert.alert('Space Limit Reached', err.message, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Go to Pro', onPress: () => navigation.navigate('MainTabs', { screen: 'Profile' }) },
        ]);
      } else {
        Alert.alert('Error', err.message);
      }
    } finally {
      setCreating(false);
    }
  }

  // Filter accepted friends by display name or @username
  const filteredFriends = friends.filter(
    (f) =>
      f.name.toLowerCase().includes(friendSearch.toLowerCase()) ||
      f.username.toLowerCase().includes(friendSearch.toLowerCase())
  );

  return (
    <ScreenBackground>
      {step === 1 ? (
        /* Step 1: Group Cover Photo, Name, Description & Category */
        <ScrollView contentContainerStyle={styles.content}>
          {/* 2-Step Progress Indicator */}
          <View style={styles.stepIndicator}>
            <View style={[styles.stepDot, { backgroundColor: theme.accent }]} />
            <View style={[styles.stepLine, { backgroundColor: theme.border }]} />
            <View style={[styles.stepDot, { backgroundColor: theme.border }]} />
          </View>

          {/* Optional Cover Avatar Picker */}
          <TouchableOpacity style={styles.photoPicker} onPress={pickCoverPhoto}>
            <Avatar
              name={name || 'S'}
              avatarUrl={null}
              color={theme.accent}
              size={84}
              borderRadius={24}
            />
            {coverAsset && (
              <View style={[styles.pickedBadge, { backgroundColor: theme.success }]}>
                <Ionicons name="checkmark" size={14} color="#fff" />
              </View>
            )}
            <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '700', marginTop: 8 }}>
              {coverAsset ? 'Space Photo Selected' : 'Add Space Photo (Optional)'}
            </Text>
          </TouchableOpacity>

          <Text style={[styles.label, { color: theme.inkSoft }]}>Space Name</Text>
          <TextInput
            style={[styles.input, { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border }]}
            placeholder="e.g. School Gang or Goa Trip"
            placeholderTextColor={theme.placeholder}
            value={name}
            onChangeText={setName}
          />

          <Text style={[styles.label, { color: theme.inkSoft }]}>Description (Optional)</Text>
          <TextInput
            style={[styles.input, { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border }]}
            placeholder="What is this circle for?"
            placeholderTextColor={theme.placeholder}
            value={description}
            onChangeText={setDescription}
          />

          <Text style={[styles.label, { color: theme.inkSoft }]}>Circle Category</Text>
          <View style={styles.catGrid}>
            {CATEGORIES.map((cat) => (
              <TouchableOpacity
                key={cat}
                style={[
                  styles.catChip,
                  { backgroundColor: category === cat ? theme.accent : theme.surface, borderColor: theme.border },
                ]}
                onPress={() => setCategory(cat)}
              >
                <Text style={{ color: category === cat ? '#fff' : theme.inkSoft, fontWeight: '700', fontSize: 13 }}>
                  {cat}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.nextBtn, { backgroundColor: theme.primary }]}
            onPress={goToStep2}
          >
            <Text style={{ color: theme.primaryText || '#fff', fontWeight: '800', fontSize: 15 }}>
              Next: Add Friends
            </Text>
            <Ionicons name="arrow-forward" size={18} color={theme.primaryText || '#fff'} />
          </TouchableOpacity>
        </ScrollView>
      ) : (
        /* Step 2: Search & Multi-Select Accepted Friends + Create Action Bar */
        <View style={{ flex: 1 }}>
          {/* Friend Search Header */}
          <View style={[styles.searchBox, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
            <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '800', marginBottom: 8 }}>
              Which friends do you want to add to "{name}"?
            </Text>
            <View style={[styles.searchWrap, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
              <Ionicons name="search" size={17} color={theme.textMuted} />
              <TextInput
                style={[styles.searchInput, { color: theme.ink }]}
                placeholder="Search your friends to add..."
                placeholderTextColor={theme.placeholder}
                value={friendSearch}
                onChangeText={setFriendSearch}
              />
            </View>
            <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 8 }}>
              Selected: {selectedIds.length} {selectedIds.length === 1 ? 'friend' : 'friends'} (only accepted friends appear here)
            </Text>
          </View>

          {/* Selectable Friends List */}
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            {filteredFriends.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Ionicons name="people-outline" size={32} color={theme.placeholder} />
                <Text style={{ color: theme.ink, fontWeight: '700', marginTop: 6 }}>
                  No friends found
                </Text>
                <Text style={{ color: theme.textMuted, textAlign: 'center', fontSize: 13, marginTop: 4 }}>
                  You can still create "{name}" now and add friends later from the Members tab.
                </Text>
              </View>
            ) : (
              filteredFriends.map((f) => {
                const selected = selectedIds.includes(f.id);
                return (
                  <TouchableOpacity
                    key={f.id}
                    style={[
                      styles.friendRow,
                      {
                        backgroundColor: selected ? theme.accentSoft : theme.surface,
                        borderColor: selected ? theme.accent : theme.border,
                      },
                    ]}
                    onPress={() => toggleFriend(f.id)}
                  >
                    <Avatar name={f.name} avatarUrl={f.avatar_url} color={f.avatar_color} size={44} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 15 }}>{f.name}</Text>
                      <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                        @{f.username} {f.bio ? `• ${f.bio}` : ''}
                      </Text>
                    </View>
                    <Ionicons
                      name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                      size={24}
                      color={selected ? theme.accent : theme.placeholder}
                    />
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>

          {/* Bottom Back / Create Footer */}
          <View
            style={[
              styles.bottomBar,
              {
                backgroundColor: theme.surface,
                borderTopColor: theme.border,
                paddingBottom: Math.max(insets.bottom, 12),
              },
            ]}
          >
            <TouchableOpacity style={styles.backStepBtn} onPress={() => setStep(1)}>
              <Text style={{ color: theme.textMuted, fontWeight: '700' }}>← Back</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.createBtn, { backgroundColor: theme.primary }]}
              onPress={handleCreate}
              disabled={creating}
            >
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '800', fontSize: 15 }}>
                {creating
                  ? 'Creating...'
                  : selectedIds.length > 0
                  ? `Add ${selectedIds.length} & Create`
                  : `Skip & Create "${name}"`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40 },
  stepIndicator: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  stepDot: { width: 12, height: 12, borderRadius: 6 },
  stepLine: { width: 60, height: 2, marginHorizontal: 6 },
  photoPicker: { alignItems: 'center', marginBottom: 20, position: 'relative' },
  pickedBadge: {
    position: 'absolute',
    top: 64,
    right: '38%',
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  input: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, marginBottom: 14, fontSize: 15 },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 24 },
  catChip: { paddingHorizontal: 15, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 13,
  },
  searchBox: { padding: 14, borderBottomWidth: 1 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  searchInput: { flex: 1, paddingVertical: 10, paddingLeft: 8, fontSize: 14 },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  emptyCard: { borderRadius: 16, padding: 24, alignItems: 'center', borderWidth: 1 },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  backStepBtn: { paddingVertical: 12, paddingHorizontal: 12 },
  createBtn: { paddingHorizontal: 22, paddingVertical: 13, borderRadius: 12 },
});
