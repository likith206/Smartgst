import React, { useState } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { useApp } from '../context/AppContext';
import { AuthStackParamList, MainStackParamList, MainTabParamList } from './types';

// Auth screens
import { LoginScreen } from '../screens/auth/LoginScreen';
import { RegisterScreen } from '../screens/auth/RegisterScreen';
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen';

// Tab screens
import { DashboardScreen } from '../screens/DashboardScreen';
import { BillHistoryScreen } from '../screens/invoices/BillHistoryScreen';
import { KhataBookScreen } from '../screens/khata/KhataBookScreen';
import { CustomersScreen } from '../screens/customers/CustomersScreen';
import { ProductsScreen } from '../screens/products/ProductsScreen';
import { ReportsScreen } from '../screens/reports/ReportsScreen';

// Detail & Form screens
import { KhataPartyScreen } from '../screens/khata/KhataPartyScreen';
import { CreateInvoiceScreen } from '../screens/invoices/CreateInvoiceScreen';
import { InvoiceDetailScreen } from '../screens/invoices/InvoiceDetailScreen';
import { InvoicePreviewScreen } from '../screens/invoices/InvoicePreviewScreen';
import { PaymentsScreen } from '../screens/invoices/PaymentsScreen';
import { CustomerFormScreen } from '../screens/customers/CustomerFormScreen';
import { CustomerDetailScreen } from '../screens/customers/CustomerDetailScreen';
import { ProductFormScreen } from '../screens/products/ProductFormScreen';
import { ProductDetailScreen } from '../screens/products/ProductDetailScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { BusinessProfilesScreen } from '../screens/settings/BusinessProfilesScreen';
import { BusinessFormScreen } from '../screens/settings/BusinessFormScreen';
import { GstSettingsScreen } from '../screens/settings/GstSettingsScreen';
import { InvoiceSettingsScreen } from '../screens/settings/InvoiceSettingsScreen';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const MainStack = createNativeStackNavigator<MainStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

const MainTabs: React.FC = () => {
  const { theme } = useTheme();
  const c = theme.colors;

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.textMuted,
        tabBarStyle: {
          backgroundColor: c.tabBarBg,
          borderTopColor: c.border,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 10.5,
          fontWeight: '700',
        },
        tabBarIcon: ({ color, size, focused }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home-outline';
          if (route.name === 'Dashboard') {
            iconName = focused ? 'home' : 'home-outline';
          } else if (route.name === 'Bills') {
            iconName = focused ? 'receipt' : 'receipt-outline';
          } else if (route.name === 'KhataBook') {
            iconName = focused ? 'book' : 'book-outline';
          } else if (route.name === 'Customers') {
            iconName = focused ? 'people' : 'people-outline';
          } else if (route.name === 'Products') {
            iconName = focused ? 'cube' : 'cube-outline';
          } else if (route.name === 'Reports') {
            iconName = focused ? 'bar-chart' : 'bar-chart-outline';
          }
          return <Ionicons name={iconName} size={size - 2} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} options={{ tabBarLabel: 'Home' }} />
      <Tab.Screen name="Bills" component={BillHistoryScreen} options={{ tabBarLabel: 'Bills' }} />
      <Tab.Screen name="KhataBook" component={KhataBookScreen} options={{ tabBarLabel: 'Khata' }} />
      <Tab.Screen name="Customers" component={CustomersScreen} options={{ tabBarLabel: 'Parties' }} />
      <Tab.Screen name="Products" component={ProductsScreen} options={{ tabBarLabel: 'Stock' }} />
      <Tab.Screen name="Reports" component={ReportsScreen} options={{ tabBarLabel: 'Reports' }} />
    </Tab.Navigator>
  );
};

export const RootNavigator: React.FC = () => {
  const { theme, colorMode } = useTheme();
  const { isBootstrapping, user, activeBusiness, triggerSync, logout } = useApp();
  const [syncingSetup, setSyncingSetup] = useState(false);
  const c = theme.colors;

  const handleRetrySync = async () => {
    setSyncingSetup(true);
    try {
      const res = await triggerSync();
      if (res && res.status !== 'synced') {
        Alert.alert('Sync', res.message);
      } else if (res && res.message === 'No cloud businesses found.') {
        Alert.alert('No Business Found', 'Create your business profile below, or sync from your first device first.');
      }
    } finally {
      setSyncingSetup(false);
    }
  };

  if (isBootstrapping) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: c.background,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator size="large" color={c.primary} />
      </View>
    );
  }

  const navTheme =
    colorMode === 'dark'
      ? {
          ...DarkTheme,
          colors: {
            ...DarkTheme.colors,
            background: c.background,
            card: c.surface,
            text: c.text,
            border: c.border,
            primary: c.primary,
          },
        }
      : {
          ...DefaultTheme,
          colors: {
            ...DefaultTheme.colors,
            background: c.background,
            card: c.surface,
            text: c.text,
            border: c.border,
            primary: c.primary,
          },
        };

  return (
    <NavigationContainer theme={navTheme}>
      {!user ? (
        <AuthStack.Navigator screenOptions={{ headerShown: false }}>
          <AuthStack.Screen name="Login" component={LoginScreen} />
          <AuthStack.Screen name="Register" component={RegisterScreen} />
          <AuthStack.Screen
            name="ForgotPassword"
            component={ForgotPasswordScreen}
          />
        </AuthStack.Navigator>
      ) : !activeBusiness ? (
        <MainStack.Navigator
          key="setup-stack"
          screenOptions={{
            headerStyle: { backgroundColor: c.surface },
            headerTintColor: c.text,
            headerTitleStyle: { fontWeight: '800' },
          }}
        >
          <MainStack.Screen
            name="BusinessForm"
            component={BusinessFormScreen}
            options={{
              title: 'Setup Business Profile',
              headerRight: () => (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <TouchableOpacity
                    onPress={handleRetrySync}
                    disabled={syncingSetup}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  >
                    <Ionicons name="sync-outline" size={18} color={c.primary} />
                    <Text style={{ color: c.primary, fontWeight: '700', fontSize: 13 }}>
                      {syncingSetup ? 'Syncing' : 'Sync'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={logout}>
                    <Ionicons name="log-out-outline" size={20} color={c.danger} />
                  </TouchableOpacity>
                </View>
              ),
            }}
          />
        </MainStack.Navigator>
      ) : (
        <MainStack.Navigator
          key="main-stack"
          screenOptions={{
            headerStyle: { backgroundColor: c.surface },
            headerTintColor: c.text,
            headerTitleStyle: { fontWeight: '800' },
          }}
        >
          <MainStack.Screen
            name="MainTabs"
            component={MainTabs}
            options={{ headerShown: false }}
          />
          <MainStack.Screen
            name="KhataParty"
            component={KhataPartyScreen}
            options={{ title: 'Khata Ledger' }}
          />
          <MainStack.Screen
            name="CreateInvoice"
            component={CreateInvoiceScreen}
            options={{ title: 'Create GST Invoice' }}
          />
          <MainStack.Screen
            name="InvoiceDetail"
            component={InvoiceDetailScreen}
            options={{ title: 'Invoice Details' }}
          />
          <MainStack.Screen
            name="InvoicePreview"
            component={InvoicePreviewScreen}
            options={{ title: 'Invoice PDF Preview' }}
          />
          <MainStack.Screen
            name="CustomerForm"
            component={CustomerFormScreen}
            options={{ title: 'Customer' }}
          />
          <MainStack.Screen
            name="CustomerDetail"
            component={CustomerDetailScreen}
            options={{ title: 'Customer Profile' }}
          />
          <MainStack.Screen
            name="ProductForm"
            component={ProductFormScreen}
            options={{ title: 'Product' }}
          />
          <MainStack.Screen
            name="ProductDetail"
            component={ProductDetailScreen}
            options={{ title: 'Product Details' }}
          />
          <MainStack.Screen
            name="Payments"
            component={PaymentsScreen}
            options={{ title: 'Payments & Dues' }}
          />
          <MainStack.Screen
            name="Settings"
            component={SettingsScreen}
            options={{ title: 'Settings' }}
          />
          <MainStack.Screen
            name="BusinessProfiles"
            component={BusinessProfilesScreen}
            options={{ title: 'Business Profiles' }}
          />
          <MainStack.Screen
            name="BusinessForm"
            component={BusinessFormScreen}
            options={{ title: 'Business Profile' }}
          />
          <MainStack.Screen
            name="GstSettings"
            component={GstSettingsScreen}
            options={{ title: 'GST Settings' }}
          />
          <MainStack.Screen
            name="InvoiceSettings"
            component={InvoiceSettingsScreen}
            options={{ title: 'Invoice & Bank Settings' }}
          />
        </MainStack.Navigator>
      )}
    </NavigationContainer>
  );
};
