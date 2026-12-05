import React from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  Image,
  StyleSheet,
  Alert,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VideoView, useVideoPlayer } from 'expo-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiFetch, resolveMediaUrl } from '../api';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export function isImageFile(name = '') {
  return /\.(jpg|jpeg|png|gif|webp|heic)(\?|$)/i.test(name);
}

export function isVideoFile(name = '') {
  return /\.(mp4|mov|m4v|webm|3gp|mkv)(\?|$)/i.test(name);
}

export function extractSharedStoryUsername(content = '') {
  const m = String(content || '').match(/^Shared @([^\s']+)'s story/i);
  return m ? m[1] : '';
}

export function isSharedStoryItem(item) {
  return (
    Boolean(item?.shared_story_id) ||
    item?.type === 'story_share' ||
    Boolean(extractSharedStoryUsername(item?.content || ''))
  );
}

export async function openSharedStoryItem(item, token, onResolved) {
  try {
    let data;
    if (item?.shared_story_id) {
      data = await apiFetch(`/api/posts/stories/${item.shared_story_id}`, { token });
    } else {
      const ownerUsername =
        item?.shared_story_owner_username || extractSharedStoryUsername(item?.content || '');
      const params = new URLSearchParams();
      if (ownerUsername) params.append('ownerUsername', ownerUsername);
      if (item?.file_url) params.append('fileUrl', item.file_url);
      data = await apiFetch(`/api/posts/stories/resolve?${params.toString()}`, { token });
    }
    if (data?.storyUser) {
      onResolved(data.storyUser);
    } else {
      Alert.alert('Story Unavailable', 'Could not load this shared story.');
    }
  } catch (err) {
    Alert.alert('Cannot Open Story', err.message || 'This story cannot be viewed.');
  }
}

export function SharedStoryChatCard({ item, isMe, onPress, accentColor }) {
  const handle =
    item?.shared_story_owner_username || extractSharedStoryUsername(item?.content || '') || 'friend';
  const thumbUrl = item?.file_url ? resolveMediaUrl(item.file_url) : '';
  const isVid = isVideoFile(item?.file_name || item?.file_url);

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={onPress}
      style={[
        styles.storyCard,
        {
          borderColor: isMe ? 'rgba(255,255,255,0.28)' : 'rgba(148,163,184,0.35)',
          backgroundColor: isMe ? 'rgba(0,0,0,0.22)' : 'rgba(15,23,42,0.06)',
        },
      ]}
    >
      <View style={styles.storyCardHeader}>
        <Ionicons name="sparkles" size={14} color={isMe ? '#FDE047' : accentColor || '#2563EB'} />
        <Text
          style={{
            color: isMe ? '#fff' : '#0F172A',
            fontSize: 12,
            fontWeight: '800',
            flex: 1,
          }}
          numberOfLines={1}
        >
          @{handle}'s Story
        </Text>
      </View>

      {!!thumbUrl && !isVid ? (
        <Image source={{ uri: thumbUrl }} style={styles.storyThumb} resizeMode="cover" />
      ) : (
        <View style={[styles.storyThumb, styles.videoStoryThumb]}>
          <Ionicons name={isVid ? 'videocam' : 'play-circle'} size={34} color="#fff" />
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700', marginTop: 4 }}>
            {isVid ? 'Video Story' : 'Story Preview'}
          </Text>
        </View>
      )}

      {!!item?.content && (
        <Text
          style={{
            color: isMe ? 'rgba(255,255,255,0.88)' : '#334155',
            fontSize: 11,
            fontWeight: '600',
            marginTop: 4,
          }}
          numberOfLines={2}
        >
          {item.content}
        </Text>
      )}

      <View style={styles.tapBadge}>
        <Ionicons name="eye-outline" size={12} color="#fff" />
        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Tap to view story</Text>
      </View>
    </TouchableOpacity>
  );
}

function FullscreenVideoContent({ uri }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  return (
    <VideoView
      player={player}
      style={styles.fullMedia}
      contentFit="contain"
      nativeControls
    />
  );
}

export default function ChatMediaViewerModal({ media, onClose }) {
  if (!media?.uri) return null;

  return (
    <Modal visible={Boolean(media)} transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.backdrop}>
        <View style={styles.topBar}>
          <Text style={styles.title} numberOfLines={1}>
            {media.title || (media.type === 'video' ? 'Shared Video' : 'Shared Photo')}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
        </View>

        <View style={styles.center}>
          {media.type === 'video' ? (
            <FullscreenVideoContent uri={media.uri} />
          ) : (
            <Image source={{ uri: media.uri }} style={styles.fullMedia} resizeMode="contain" />
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  storyCard: {
    width: 196,
    borderRadius: 12,
    padding: 8,
    borderWidth: 1,
    gap: 4,
  },
  storyCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 2,
  },
  storyThumb: {
    width: '100%',
    height: 132,
    borderRadius: 9,
  },
  videoStoryThumb: {
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tapBadge: {
    marginTop: 4,
    backgroundColor: 'rgba(0,0,0,0.58)',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  backdrop: {
    flex: 1,
    backgroundColor: '#000',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  title: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
    marginRight: 12,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullMedia: {
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT * 0.78,
  },
});
