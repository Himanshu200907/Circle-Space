import React, { useState } from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';

export default function QRScannerModal({ visible, onClose, onScanned }) {
  const { theme } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [locked, setLocked] = useState(false);

  function handleBarcode({ data }) {
    if (locked || !data) return;
    setLocked(true);
    onScanned(data);
    setTimeout(() => setLocked(false), 1500);
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <Text style={styles.title}>Scan Friend's QR</Text>
          <TouchableOpacity onPress={onClose} style={{ padding: 6 }}>
            <Ionicons name="close" size={26} color="#fff" />
          </TouchableOpacity>
        </View>

        {!permission?.granted ? (
          <View style={styles.permBox}>
            <Ionicons name="qr-code-outline" size={56} color="#fff" />
            <Text style={styles.permText}>Allow camera access to scan a friend's QR code.</Text>
            <TouchableOpacity
              style={[styles.permBtn, { backgroundColor: theme.accent }]}
              onPress={requestPermission}
            >
              <Text style={{ color: '#fff', fontWeight: '700' }}>Allow Camera</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={handleBarcode}
            />
            <View style={styles.overlay}>
              <View style={styles.scanFrame} />
              <Text style={styles.hint}>Point at a CircleSpace profile QR code</Text>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 48,
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  permBox: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28, gap: 14 },
  permText: { color: '#fff', textAlign: 'center', fontSize: 14 },
  permBtn: { paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 20 },
  scanFrame: {
    width: 230,
    height: 230,
    borderRadius: 24,
    borderWidth: 3,
    borderColor: '#fff',
    backgroundColor: 'transparent',
  },
  hint: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 14,
  },
});
