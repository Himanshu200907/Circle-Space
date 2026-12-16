// HINGLISH SUMMARY (FE-A): Phone ka camera khol kar dost ka QR code live scan karti hai aur turant uska profile open ya invite accept karwa deti hai.

/**
 * @file QRScannerModal.js
 * @description Camera-based QR code scanner modal with permission recovery and manual username/ID/invite-code fallback input.
 *
 * Layer / Owner: Mobile Social / Growth & Discovery UI (`src/components`)
 * Key Symbols:
 *   - `QRScannerModal` (default export) — Manages `expo-camera` permissions, single-shot QR scan locking, and manual code entry.
 *
 * Data / Render Flow:
 *   1. On open (`visible === true`), resets scan lock & manual input and requests camera permission if not permanently denied.
 *   2. If camera permission is missing, shows an actionable prompt (either re-request or `Linking.openSettings()` when blocked).
 *   3. When granted, mounts `<CameraView>` restricted to `barcodeTypes: ['qr']`; `locked` prevents duplicate `onScanned` triggers across rapid camera frames.
 *   4. Bottom bar always permits typing `@username`, `#ID`, or an invite code even when camera access is unavailable.
 */
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  Linking,
  KeyboardAvoidingView,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';

/**
 * Full-screen QR scanner modal for adding friends via camera scan or manual code entry.
 * @param {object} props
 * @param {boolean} props.visible - Controls modal visibility.
 * @param {() => void} props.onClose - Closes the scanner modal.
 * @param {(payload: string) => void} props.onScanned - Receives scanned QR string or trimmed manual input.
 * @returns {JSX.Element}
 */
export default function QRScannerModal({ visible, onClose, onScanned }) {
  const { theme } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  // Prevents firing `onScanned` multiple times before the parent closes or processes the first scan
  const [locked, setLocked] = useState(false);
  const [manualInput, setManualInput] = useState('');

  // Reset state and trigger camera permission prompt whenever modal opens
  useEffect(() => {
    if (!visible) return;
    setLocked(false);
    setManualInput('');
    if (!permission?.granted && permission?.canAskAgain !== false) {
      requestPermission().catch(() => {});
    }
  }, [visible, permission?.granted, permission?.canAskAgain, requestPermission]);

  /**
   * Single-shot handler invoked by `CameraView` when a QR code is decoded.
   * @param {{ data: string }} event - Barcode scan event payload.
   */
  function handleBarcode({ data }) {
    if (locked || !data) return;
    setLocked(true);
    onScanned(data);
  }

  /**
   * Submits a manually typed `@username`, user ID, or invite code to the same `onScanned` pipeline.
   */
  function submitManual() {
    const clean = manualInput.trim();
    if (!clean) return;
    setLocked(true);
    onScanned(clean);
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.container} behavior="padding">
        {/* Top Modal Header */}
        <View style={styles.topBar}>
          <Text style={styles.title}>Scan Friend's QR</Text>
          <TouchableOpacity onPress={onClose} style={{ padding: 6 }}>
            <Ionicons name="close" size={26} color="#fff" />
          </TouchableOpacity>
        </View>

        {/* Camera Viewport or Permission Fallback */}
        {!permission?.granted ? (
          <View style={styles.permBox}>
            <Ionicons name="qr-code-outline" size={56} color="#fff" />
            <Text style={styles.permText}>
              {permission?.canAskAgain === false
                ? 'Camera permission is blocked in Android settings. Open Settings to allow camera access, or enter the code below.'
                : 'Allow camera access to scan a friend’s QR code.'}
            </Text>
            <TouchableOpacity
              style={[styles.permBtn, { backgroundColor: theme.accent }]}
              onPress={() => {
                if (permission?.canAskAgain === false) {
                  Linking.openSettings();
                } else {
                  requestPermission();
                }
              }}
            >
              <Text style={{ color: '#fff', fontWeight: '700' }}>
                {permission?.canAskAgain === false ? 'Open Settings' : 'Allow Camera'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            {/* Mount CameraView only while modal is visible so hardware camera releases on close */}
            {visible && (
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={locked ? undefined : handleBarcode}
              />
            )}
            {/* Viewfinder Frame Overlay */}
            <View style={styles.overlay}>
              <View style={styles.scanFrame} />
              <Text style={styles.hint}>Point at a FriendSpace profile QR code</Text>
            </View>
          </View>
        )}

        {/* Persistent Manual Entry Bar */}
        <View style={[styles.manualBar, { backgroundColor: '#0F172A', borderTopColor: '#1E293B' }]}>
          <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '700', marginBottom: 6 }}>
            Or enter @username, User #ID, or Invite Code
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput
              style={styles.manualInput}
              placeholder="@username or invite code..."
              placeholderTextColor="#64748B"
              autoCapitalize="none"
              value={manualInput}
              onChangeText={setManualInput}
              onSubmitEditing={submitManual}
            />
            <TouchableOpacity
              style={[styles.manualBtn, { backgroundColor: theme.accent }]}
              onPress={submitManual}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Add</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Scanner layout, viewfinder frame, permission prompt, and manual input bar styles.
 */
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
  permText: { color: '#fff', textAlign: 'center', fontSize: 14, lineHeight: 20 },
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
  manualBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: 1,
  },
  manualInput: {
    flex: 1,
    backgroundColor: '#1E293B',
    color: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
  },
  manualBtn: {
    paddingHorizontal: 18,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
