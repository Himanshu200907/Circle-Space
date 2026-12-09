import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, resolveMediaUrl } from '../api';
import { useTheme } from '../context/ThemeContext';
import FilteredPhoto from './FilteredPhoto';

export default function PostPartialDeleteModal({ post, visible, token, onClose, onUpdated }) {
  const { theme } = useTheme();
  const [selectedIndices, setSelectedIndices] = useState([]);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (visible) setSelectedIndices([]);
  }, [visible, post?.id]);

  if (!post) return null;
  const mediaList =
    post.media_items?.length > 0
      ? post.media_items
      : post.image_url
      ? [{ url: post.image_url, mediaType: post.media_type || 'image' }]
      : [];

  function toggleIdx(idx) {
    setSelectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  }

  async function deleteSelectedPhotos() {
    if (!selectedIndices.length) return;
    Alert.alert(
      'Delete Selected',
      selectedIndices.length === mediaList.length
        ? 'All photos selected — this will delete the entire post.'
        : `Delete ${selectedIndices.length} selected photo(s) from this post?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setDeleting(true);
              const res = await apiFetch(`/api/posts/${post.id}/media`, {
                method: 'PATCH',
                token,
                body: { removeIndices: selectedIndices },
              });
              onClose();
              onUpdated?.(res);
            } catch (err) {
              Alert.alert('Delete Error', err.message);
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <SafeAreaView
          edges={['bottom']}
          style={[styles.card, { backgroundColor: theme.surface }]}
        >
          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: theme.ink }]}>Delete Particular Photo(s)</Text>
              <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                Tap 1 or more photos out of {mediaList.length} to remove
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={22} color={theme.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={styles.grid}>
            {mediaList.map((m, idx) => {
              const selected = selectedIndices.includes(idx);
              return (
                <TouchableOpacity
                  key={`${m.url}_${idx}`}
                  onPress={() => toggleIdx(idx)}
                  style={[
                    styles.tile,
                    { borderColor: selected ? '#EF4444' : theme.border, borderWidth: selected ? 3 : 1 },
                  ]}
                >
                  {m.mediaType === 'video' ? (
                    <View style={styles.vidBox}>
                      <Ionicons name="videocam" size={26} color="#fff" />
                      <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>Video #{idx + 1}</Text>
                    </View>
                  ) : (
                    <FilteredPhoto
                      uri={resolveMediaUrl(m.url)}
                      filter={post.filter || 'original'}
                      style={{ width: '100%', height: '100%' }}
                    />
                  )}
                  <View
                    style={[
                      styles.checkCircle,
                      { backgroundColor: selected ? '#EF4444' : 'rgba(0,0,0,0.55)' },
                    ]}
                  >
                    <Ionicons
                      name={selected ? 'checkmark' : 'ellipse-outline'}
                      size={15}
                      color="#fff"
                    />
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity onPress={onClose} style={{ padding: 10 }}>
              <Text style={{ color: theme.textMuted, fontWeight: '700' }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={deleteSelectedPhotos}
              disabled={deleting || selectedIndices.length === 0}
              style={[
                styles.delBtn,
                (deleting || selectedIndices.length === 0) && { opacity: 0.45 },
              ]}
            >
              {deleting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                  Delete Selected ({selectedIndices.length})
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  card: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 17, fontWeight: '900' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: '31.5%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden', position: 'relative' },
  vidBox: { flex: 1, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center', gap: 4 },
  checkCircle: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
  delBtn: { backgroundColor: '#DC2626', paddingHorizontal: 18, paddingVertical: 11, borderRadius: 12 },
});
