import React, { createContext, useContext, useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppTheme, ColorMode, DARK_THEME, LIGHT_THEME } from '../theme/theme';

type ThemePreference = 'light' | 'dark' | 'system';

interface ThemeContextValue {
  theme: AppTheme;
  preference: ThemePreference;
  colorMode: ColorMode;
  setPreference: (pref: ThemePreference) => Promise<void>;
  toggleTheme: () => Promise<void>;
}

const STORAGE_KEY = 'smartgst_theme_preference';

const ThemeContext = createContext<ThemeContextValue>({
  theme: LIGHT_THEME,
  preference: 'light',
  colorMode: 'light',
  setPreference: async () => {},
  toggleTheme: async () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('light');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((val) => {
      if (val === 'light' || val === 'dark' || val === 'system') {
        setPreferenceState(val);
      }
    });
  }, []);

  const colorMode: ColorMode =
    preference === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : preference;

  const theme = colorMode === 'dark' ? DARK_THEME : LIGHT_THEME;

  const setPreference = async (pref: ThemePreference) => {
    setPreferenceState(pref);
    await AsyncStorage.setItem(STORAGE_KEY, pref);
  };

  const toggleTheme = async () => {
    const next: ThemePreference = colorMode === 'dark' ? 'light' : 'dark';
    await setPreference(next);
  };

  return (
    <ThemeContext.Provider
      value={{ theme, preference, colorMode, setPreference, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
