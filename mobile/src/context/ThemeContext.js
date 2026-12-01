import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const THEME_KEY = 'circlespace_theme_id';

export const THEMES = {
  retro_warm: {
    id: 'retro_warm',
    name: 'Retro Cream',
    badge: 'Warm Light',
    isDark: false,
    bg: '#F8F4EC',
    surface: '#FFFDF9',
    surfaceMuted: '#EFE9DD',
    border: '#E3DACB',
    ink: '#1F1A17',
    inkSoft: '#4A4038',
    textMuted: '#7C7065',
    placeholder: '#A59A8E',
    primary: '#231F1D',
    accent: '#C2593F',
    accentSoft: '#F9E4DD',
    accentText: '#9E3E26',
    success: '#2E7D5B',
    successSoft: '#DCF2E7',
    warning: '#C97A16',
    warningSoft: '#FCEFD8',
    danger: '#C83E3B',
    dangerSoft: '#FBE3E2',
    proBg: '#F6E4BE',
    proText: '#7D510D',
    bubbleMe: '#C2593F',
    bubbleOther: '#FFFDF9',
    patternOrb1: 'rgba(194, 89, 63, 0.08)',
    patternOrb2: 'rgba(46, 125, 91, 0.07)',
  },
  clean_light: {
    id: 'clean_light',
    name: 'Crisp Paper',
    badge: 'Minimal Light',
    isDark: false,
    bg: '#F4F6F8',
    surface: '#FFFFFF',
    surfaceMuted: '#EAECEF',
    border: '#DDE1E6',
    ink: '#111827',
    inkSoft: '#374151',
    textMuted: '#6B7280',
    placeholder: '#9CA3AF',
    primary: '#18181B',
    accent: '#0F766E',
    accentSoft: '#CCFBF1',
    accentText: '#115E59',
    success: '#16A34A',
    successSoft: '#DCFCE7',
    warning: '#D97706',
    warningSoft: '#FEF3C7',
    danger: '#DC2626',
    dangerSoft: '#FEE2E2',
    proBg: '#FEF3C7',
    proText: '#92400E',
    bubbleMe: '#0F766E',
    bubbleOther: '#FFFFFF',
    patternOrb1: 'rgba(15, 118, 110, 0.07)',
    patternOrb2: 'rgba(59, 130, 246, 0.06)',
  },
  midnight_dark: {
    id: 'midnight_dark',
    name: 'Midnight Film',
    badge: 'Dark',
    isDark: true,
    bg: '#101216',
    surface: '#191C22',
    surfaceMuted: '#242933',
    border: '#2E3440',
    ink: '#F3F4F6',
    inkSoft: '#D1D5DB',
    textMuted: '#9CA3AF',
    placeholder: '#6B7280',
    primary: '#F3F4F6',
    primaryText: '#111827',
    accent: '#E07A5F',
    accentSoft: 'rgba(224, 122, 95, 0.18)',
    accentText: '#F4A28C',
    success: '#34D399',
    successSoft: 'rgba(52, 211, 153, 0.16)',
    warning: '#FBBF24',
    warningSoft: 'rgba(251, 191, 36, 0.16)',
    danger: '#F87171',
    dangerSoft: 'rgba(248, 113, 113, 0.16)',
    proBg: 'rgba(251, 191, 36, 0.2)',
    proText: '#FDE68A',
    bubbleMe: '#E07A5F',
    bubbleOther: '#191C22',
    patternOrb1: 'rgba(224, 122, 95, 0.10)',
    patternOrb2: 'rgba(99, 102, 241, 0.08)',
  },
  forest_dark: {
    id: 'forest_dark',
    name: 'Pine Dark',
    badge: 'Deep Green',
    isDark: true,
    bg: '#0C1412',
    surface: '#13201D',
    surfaceMuted: '#1B2E29',
    border: '#253D37',
    ink: '#ECFDF5',
    inkSoft: '#C6E7DD',
    textMuted: '#86AFA4',
    placeholder: '#5A7D74',
    primary: '#34D399',
    primaryText: '#06281E',
    accent: '#2DD4BF',
    accentSoft: 'rgba(45, 212, 191, 0.16)',
    accentText: '#5EEAD4',
    success: '#34D399',
    successSoft: 'rgba(52, 211, 153, 0.16)',
    warning: '#FBBF24',
    warningSoft: 'rgba(251, 191, 36, 0.16)',
    danger: '#F87171',
    dangerSoft: 'rgba(248, 113, 113, 0.16)',
    proBg: 'rgba(251, 191, 36, 0.2)',
    proText: '#FDE68A',
    bubbleMe: '#0D9488',
    bubbleOther: '#13201D',
    patternOrb1: 'rgba(45, 212, 191, 0.09)',
    patternOrb2: 'rgba(16, 185, 129, 0.08)',
  },
  sunset_clay: {
    id: 'sunset_clay',
    name: 'Sunset Polaroid',
    badge: 'Soft Peach',
    isDark: false,
    bg: '#FDF5F0',
    surface: '#FFFFFF',
    surfaceMuted: '#F5E6DE',
    border: '#EAD6CB',
    ink: '#2A1B16',
    inkSoft: '#5A4139',
    textMuted: '#8B7067',
    placeholder: '#B69E95',
    primary: '#3B231C',
    accent: '#D94F4F',
    accentSoft: '#FDE4E4',
    accentText: '#B53030',
    success: '#2E7D5B',
    successSoft: '#DCF2E7',
    warning: '#D97706',
    warningSoft: '#FEF3C7',
    danger: '#C83E3B',
    dangerSoft: '#FBE3E2',
    proBg: '#FBE5C8',
    proText: '#8A4F11',
    bubbleMe: '#D94F4F',
    bubbleOther: '#FFFFFF',
    patternOrb1: 'rgba(217, 79, 79, 0.08)',
    patternOrb2: 'rgba(245, 158, 11, 0.08)',
  },
};

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [themeId, setThemeId] = useState('retro_warm');

  useEffect(() => {
    AsyncStorage.getItem(THEME_KEY).then((saved) => {
      if (saved && THEMES[saved]) {
        setThemeId(saved);
      }
    });
  }, []);

  async function selectTheme(id) {
    if (!THEMES[id]) return;
    setThemeId(id);
    await AsyncStorage.setItem(THEME_KEY, id);
  }

  const theme = THEMES[themeId] || THEMES.retro_warm;

  return (
    <ThemeContext.Provider value={{ theme, themeId, selectTheme, themes: Object.values(THEMES) }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
