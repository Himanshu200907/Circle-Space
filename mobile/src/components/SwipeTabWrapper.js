// HINGLISH SUMMARY (FE-A): Is wrapper ki wajah se user Home <-> Camera <-> Messages <-> Profile tabs ke beech left/right swipe karke easily switch kar sakta hai.

/**
 * @file SwipeTabWrapper.js
 * @description Horizontal swipe-gesture wrapper allowing users to navigate between adjacent bottom-tab screens.
 *
 * Layer / Owner: Mobile Navigation / Gesture Helper (`src/components`)
 * Key Symbols:
 *   - `SwipeTabWrapper` (default export) — Wraps a tab screen's root view with a `PanResponder` that detects deliberate horizontal swipes.
 *
 * Data / Render Flow:
 *   1. Resolves navigation instance from explicit `navigation` prop or React Navigation's `useNavigation()` hook.
 *   2. Memoizes a `PanResponder` keyed on `enabled`, `prevTab`, `nextTab`, and `nav`.
 *   3. In `onMoveShouldSetPanResponder`, requires `absX > 28` and `absX > absY * 1.9` so vertical scroll lists and normal taps are not hijacked.
 *   4. On release, `gs.dx < -65` navigates forward to `nextTab` and `gs.dx > 65` navigates back to `prevTab`.
 */
import React, { useMemo } from 'react';
import { PanResponder, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

/**
 * Wraps a tab screen to support left/right horizontal swipe navigation between tabs.
 * @param {object} props
 * @param {React.ReactNode} props.children - Tab screen content.
 * @param {string} [props.prevTab] - Route name to navigate to on a rightward swipe (`dx > 65`).
 * @param {string} [props.nextTab] - Route name to navigate to on a leftward swipe (`dx < -65`).
 * @param {object} [props.navigation] - Optional React Navigation prop; falls back to `useNavigation()`.
 * @param {boolean} [props.enabled=true] - Disables swipe interception when false (e.g., while a modal or carousel is active).
 * @param {object|Array} [props.style] - Optional container style overrides.
 * @returns {JSX.Element}
 */
export default function SwipeTabWrapper({
  children,
  prevTab,
  nextTab,
  navigation,
  enabled = true,
  style,
}) {
  // Prefer explicit navigation prop when provided, otherwise fall back to context hook
  const hookNavigation = useNavigation();
  const nav = navigation || hookNavigation;

  // Memoize PanResponder so gesture handlers are only recreated when navigation targets or enabled flag change
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        // Evaluate during move phase rather than start phase so inner buttons/scrollviews keep priority
        onMoveShouldSetPanResponder: (_evt, gs) => {
          if (!enabled) return false;
          const absX = Math.abs(gs.dx);
          const absY = Math.abs(gs.dy);
          // Only claim clear horizontal tab swipes; leave taps & vertical FlatLists alone
          return absX > 28 && absX > absY * 1.9;
        },
        // Trigger tab switch only when the completed horizontal drag passes the 65px threshold
        onPanResponderRelease: (_evt, gs) => {
          if (!enabled) return;
          if (gs.dx < -65 && nextTab) {
            nav?.navigate?.(nextTab);
          } else if (gs.dx > 65 && prevTab) {
            nav?.navigate?.(prevTab);
          }
        },
      }),
    [enabled, prevTab, nextTab, nav]
  );

  return (
    <View style={[{ flex: 1 }, style]} {...panResponder.panHandlers}>
      {/* Wrapped tab screen subtree */}
      {children}
    </View>
  );
}
