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

export default function App() {
  return (
    <SafeAreaProvider>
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
