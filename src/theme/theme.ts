export type ColorMode = 'light' | 'dark';

export interface AppTheme {
  mode: ColorMode;
  colors: {
    background: string;
    surface: string;
    surfaceAlt: string;
    card: string;
    primary: string; // Navy Blue
    primaryDark: string;
    primaryLight: string;
    accent: string; // Green
    accentLight: string;
    text: string;
    textSecondary: string;
    textMuted: string;
    border: string;
    inputBg: string;
    success: string;
    successBg: string;
    warning: string;
    warningBg: string;
    danger: string;
    dangerBg: string;
    info: string;
    infoBg: string;
    white: string;
    tabBarBg: string;
    shadow: string;
  };
  spacing: {
    xs: number;
    sm: number;
    md: number;
    lg: number;
    xl: number;
  };
  radius: {
    sm: number;
    md: number;
    lg: number;
    xl: number;
  };
}

export const LIGHT_THEME: AppTheme = {
  mode: 'light',
  colors: {
    background: '#F4F7FA',
    surface: '#FFFFFF',
    surfaceAlt: '#EEF3F8',
    card: '#FFFFFF',
    primary: '#0F294A',
    primaryDark: '#091A32',
    primaryLight: '#E7EEF7',
    accent: '#15803D',
    accentLight: '#DCFCE7',
    text: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#64748B',
    border: '#DCE3EC',
    inputBg: '#FFFFFF',
    success: '#15803D',
    successBg: '#DCFCE7',
    warning: '#B45309',
    warningBg: '#FEF3C7',
    danger: '#B91C1C',
    dangerBg: '#FEE2E2',
    info: '#1D4ED8',
    infoBg: '#DBEAFE',
    white: '#FFFFFF',
    tabBarBg: '#FFFFFF',
    shadow: '#0F294A',
  },
  spacing: { xs: 4, sm: 8, md: 14, lg: 20, xl: 28 },
  radius: { sm: 8, md: 12, lg: 16, xl: 20 },
};

export const DARK_THEME: AppTheme = {
  mode: 'dark',
  colors: {
    background: '#0B1220',
    surface: '#131D2E',
    surfaceAlt: '#1B283D',
    card: '#131D2E',
    primary: '#2B5B9E',
    primaryDark: '#1E3A5F',
    primaryLight: '#1B2D47',
    accent: '#22C55E',
    accentLight: '#143322',
    text: '#F1F5F9',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    border: '#25354D',
    inputBg: '#19263B',
    success: '#22C55E',
    successBg: '#143322',
    warning: '#F59E0B',
    warningBg: '#3A280A',
    danger: '#EF4444',
    dangerBg: '#3B1518',
    info: '#60A5FA',
    infoBg: '#172844',
    white: '#FFFFFF',
    tabBarBg: '#131D2E',
    shadow: '#000000',
  },
  spacing: { xs: 4, sm: 8, md: 14, lg: 20, xl: 28 },
  radius: { sm: 8, md: 12, lg: 16, xl: 20 },
};
