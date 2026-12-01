import React, { useState } from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { resolveMediaUrl } from '../api';
import Avatar from './Avatar';
import FilteredPhoto from './FilteredPhoto';

function timeLeftLabel(expiresAt) {
  if (!expiresAt) return '24h Story';
  const exp = new Date(expiresAt.replace(' ', 'T') + (expiresAt.includes('Z') ? '' : 'Z')).getTime();
  const hrs = Math.max(1, Math.round((exp - Date.now()) / 3600000));
  return `${hrs}h left`;
}

export default function StoryViewerModal({ storyUser, visible, onClose }) {
  const [index, setIndex] = useState(0);

  if (!storyUser || !storyUser.items?.length) return null;
  const current = storyUser.items[index] || storyUser.items[0];

  function handleNext() {
    if (index + 1 < storyUser.items.length) {
      setIndex(index + 1);
    } else {
      setIndex(0);
      onClose();
    }
  }

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={onClose}>
      <View style={styles.container}>
        {/* Progress bars */}
        <View style={styles.progressRow}>
          {storyUser.items.map((item, idx) => (
            <View
              key={item.id}
              style={[
                styles.progressSeg,
                { backgroundColor: idx <= index ? '#fff' : 'rgba(255,255,255,0.3)' },
              ]}
            />
          ))}
        </View>

        <View style={styles.topBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar
              name={storyUser.name}
              avatarUrl={storyUser.avatar_url}
              color={storyUser.avatar_color}
              size={36}
            />
            <View>
              <Text style={styles.name}>{storyUser.name}</Text>
              <Text style={styles.time}>
                @{storyUser.username} • {timeLeftLabel(current.expires_at)}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={() => {
              setIndex(0);
              onClose();
            }}
            style={{ padding: 6 }}
          >
            <Ionicons name="close" size={26} color="#fff" />
          </TouchableOpacity>
        </View>

        <TouchableOpacity activeOpacity={0.95} style={styles.photoWrap} onPress={handleNext}>
          <FilteredPhoto
            uri={resolveMediaUrl(current.image_url)}
            filter={current.filter || 'original'}
            style={styles.photo}
            resizeMode="contain"
          />
        </TouchableOpacity>

        {!!current.caption && (
          <View style={styles.captionBox}>
            <Text style={styles.captionText}>{current.caption}</Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000', paddingTop: 44, paddingBottom: 28 },
  progressRow: { flexDirection: 'row', gap: 4, paddingHorizontal: 14, marginBottom: 12 },
  progressSeg: { flex: 1, height: 3, borderRadius: 2 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  name: { color: '#fff', fontSize: 14, fontWeight: '700' },
  time: { color: 'rgba(255,255,255,0.72)', fontSize: 11 },
  photoWrap: { flex: 1, justifyContent: 'center' },
  photo: { width: '100%', height: '100%' },
  captionBox: {
    marginHorizontal: 20,
    marginTop: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  captionText: { color: '#fff', fontSize: 14, textAlign: 'center' },
});
