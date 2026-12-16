// HINGLISH SUMMARY (FE-A): Ye chhoti styling file hai jo fallback colors (COLORS) aur cards ke soft shadows (SHADOW) ke constants deti hai.

/**
 * @file theme.js
 * @description Static default design tokens (light palette & cross-platform card shadow).
 *
 * Layer / Owner: Mobile Styling Constants (`src/theme.js`).
 * Key Symbols:
 *   - `COLORS`: Default semantic color tokens used as static fallback outside `ThemeContext`.
 *   - `SHADOW`: Shared elevation/shadow preset for iOS (`shadow*`) and Android (`elevation`).
 *
 * Note: Dynamic multi-theme switching at runtime is managed by `src/context/ThemeContext.js`.
 */

/** Default static color tokens for surfaces, typography, status pills, and chat bubbles. */
export const COLORS = {
  // Backgrounds & borders
  bg: '#F7F8FA',
  surface: '#FFFFFF',
  surfaceMuted: '#F1F3F6',
  border: '#E5E7EB',
  // Text hierarchy
  ink: '#111827',
  inkSoft: '#374151',
  textMuted: '#6B7280',
  placeholder: '#9CA3AF',
  // Brand & interactive accent
  primary: '#18181B',
  accent: '#0F766E',
  accentSoft: '#CCFBF1',
  accentText: '#115E59',
  // Semantic feedback states
  success: '#16A34A',
  successSoft: '#DCFCE7',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  // Subscription & chat bubble tokens
  proBg: '#FEF3C7',
  proText: '#92400E',
  bubbleMe: '#0F766E',
  bubbleOther: '#FFFFFF',
};

/** Subtle cross-platform card shadow (iOS shadow properties + Android elevation). */
export const SHADOW = {
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.05,
  shadowRadius: 4,
  elevation: 2,
};
