import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { AppProvider } from './src/context/AppContext';
import { AppAlertProvider } from './src/components/AppAlertProvider';
import { RootNavigator } from './src/navigation/RootNavigator';

const AppShell: React.FC = () => {
  const { colorMode } = useTheme();

  return (
    <>
      <StatusBar style={colorMode === 'dark' ? 'light' : 'dark'} />
      <RootNavigator />
    </>
  );
};

const WEB_INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={WEB_INITIAL_METRICS} style={{ flex: 1 }}>
      <ThemeProvider>
        <AppAlertProvider>
          <AppProvider>
            <AppShell />
          </AppProvider>
        </AppAlertProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
