import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { AppProvider, useApp } from './src/context/AppContext';
import { RootNavigator } from './src/navigation/RootNavigator';

SplashScreen.preventAutoHideAsync().catch(() => {});

const AppShell: React.FC = () => {
  const { colorMode } = useTheme();
  const { isBootstrapping } = useApp();

  useEffect(() => {
    if (!isBootstrapping) {
      SplashScreen.hide();
    }
  }, [isBootstrapping]);

  return (
    <>
      <StatusBar style={colorMode === 'dark' ? 'light' : 'dark'} />
      <RootNavigator />
    </>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppProvider>
          <AppShell />
        </AppProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
