import React, { useMemo } from 'react';
import { PanResponder, View } from 'react-native';

export default function SwipeTabWrapper({
  children,
  prevTab,
  nextTab,
  navigation,
  enabled = true,
  style,
}) {
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gs) => {
          if (!enabled) return false;
          const absX = Math.abs(gs.dx);
          const absY = Math.abs(gs.dy);
          // Only claim clear horizontal tab swipes; leave taps & vertical FlatLists alone
          return absX > 28 && absX > absY * 1.9;
        },
        onPanResponderRelease: (_evt, gs) => {
          if (!enabled) return;
          if (gs.dx < -65 && nextTab) {
            navigation?.navigate?.(nextTab);
          } else if (gs.dx > 65 && prevTab) {
            navigation?.navigate?.(prevTab);
          }
        },
      }),
    [enabled, prevTab, nextTab, navigation]
  );

  return (
    <View style={[{ flex: 1 }, style]} {...panResponder.panHandlers}>
      {children}
    </View>
  );
}
