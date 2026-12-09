import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

export default function VoiceRecordingBar({
  startTimeMs,
  isLocked,
  onToggleLock,
  onCancel,
  onSend,
  dark = false,
  accentColor = '#6366F1',
  textColor = '#0F172A',
  mutedColor = '#64748B',
  surfaceColor = '#F1F5F9',
}) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const start = startTimeMs || Date.now();
    setElapsedSec(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    const id = setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    }, 500);
    return () => clearInterval(id);
  }, [startTimeMs]);

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: dark ? 'rgba(255,255,255,0.12)' : surfaceColor,
          borderColor: isLocked ? '#16A34A' : 'rgba(239, 68, 68, 0.45)',
        },
      ]}
    >
      <TouchableOpacity onPress={onCancel} style={styles.cancelBtn} hitSlop={8}>
        <Ionicons name="trash-outline" size={17} color="#EF4444" />
        <Text style={styles.cancelText}>Cancel</Text>
      </TouchableOpacity>

      <View style={styles.centerRow}>
        <View style={[styles.dot, { backgroundColor: isLocked ? '#16A34A' : '#EF4444' }]} />
        <Text style={[styles.timerText, { color: dark ? '#fff' : textColor }]}>
          {formatDuration(elapsedSec)}
        </Text>
        <Text
          style={[styles.hintText, { color: isLocked ? '#16A34A' : dark ? '#CBD5E1' : mutedColor }]}
          numberOfLines={1}
        >
          {isLocked ? 'Locked · Speak freely' : 'Recording...'}
        </Text>
      </View>

      <TouchableOpacity
        onPress={onToggleLock}
        style={[
          styles.lockBtn,
          {
            backgroundColor: isLocked ? '#16A34A' : dark ? 'rgba(255,255,255,0.16)' : '#E2E8F0',
          },
        ]}
        hitSlop={6}
      >
        <Ionicons
          name={isLocked ? 'lock-closed' : 'lock-open-outline'}
          size={16}
          color={isLocked ? '#fff' : dark ? '#F8FAFC' : textColor}
        />
      </TouchableOpacity>

      <TouchableOpacity
        onPress={onSend}
        style={[styles.sendBtn, { backgroundColor: isLocked ? '#16A34A' : accentColor }]}
        hitSlop={6}
      >
        <Ionicons name="send" size={16} color="#fff" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 22,
    borderWidth: 1,
  },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
  },
  cancelText: { color: '#EF4444', fontSize: 11, fontWeight: '800' },
  centerRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  timerText: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  hintText: { fontSize: 11, fontWeight: '600', flex: 1 },
  lockBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
