import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  NavigationState,
  useNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { useApp } from '../context/AppContext';
import { WebAlert as Alert } from '../utils/webAlert';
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

const DESKTOP_BREAKPOINT = 900;

const SIDEBAR_TABS: {
  route: keyof MainTabParamList;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}[] = [
  { route: 'Dashboard', label: 'Dashboard', icon: 'home-outline', activeIcon: 'home' },
  { route: 'Bills', label: 'Bills', icon: 'receipt-outline', activeIcon: 'receipt' },
  { route: 'KhataBook', label: 'Khata Book', icon: 'book-outline', activeIcon: 'book' },
  { route: 'Customers', label: 'Parties', icon: 'people-outline', activeIcon: 'people' },
  { route: 'Products', label: 'Stock', icon: 'cube-outline', activeIcon: 'cube' },
  { route: 'Reports', label: 'Reports', icon: 'bar-chart-outline', activeIcon: 'bar-chart' },
];

function extractActiveRouteName(state: NavigationState | undefined): string {
  if (!state || !state.routes || state.routes.length === 0) return 'Dashboard';
  const current = state.routes[state.index ?? 0];
  if (current.state) {
    return extractActiveRouteName(current.state as NavigationState);
  }
  return current.name;
}

const MainTabs: React.FC<{ isDesktop: boolean }> = ({ isDesktop }) => {
  const { theme } = useTheme();
  const c = theme.colors;

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.textMuted,
        tabBarStyle: isDesktop
          ? { display: 'none' }
          : {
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
      <Tab.Screen name="Dashboard" options={{ tabBarLabel: 'Home' }}>
        {() => <DashboardScreen />}
      </Tab.Screen>
      <Tab.Screen name="Bills" component={BillHistoryScreen} options={{ tabBarLabel: 'Bills' }} />
      <Tab.Screen name="KhataBook" component={KhataBookScreen} options={{ tabBarLabel: 'Khata' }} />
      <Tab.Screen name="Customers" component={CustomersScreen} options={{ tabBarLabel: 'Parties' }} />
      <Tab.Screen name="Products" component={ProductsScreen} options={{ tabBarLabel: 'Stock' }} />
      <Tab.Screen name="Reports" component={ReportsScreen} options={{ tabBarLabel: 'Reports' }} />
    </Tab.Navigator>
  );
};

export const RootNavigator: React.FC = () => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_BREAKPOINT;

  const { theme, colorMode, toggleTheme } = useTheme();
  const {
    isBootstrapping,
    user,
    activeBusiness,
    isOnline,
    pendingSyncCount,
    cloudSessionMissing,
    isCloudSyncEnabled,
    triggerSync,
    logout,
  } = useApp();
  const [syncingSetup, setSyncingSetup] = useState(false);
  const [activeRouteName, setActiveRouteName] = useState<string>('Dashboard');
  const navigationRef = useNavigationContainerRef<MainStackParamList>();
  const c = theme.colors;

  const handleRetrySync = async () => {
    setSyncingSetup(true);
    try {
      const res = await triggerSync();
      if (res && res.status !== 'synced') {
        Alert.alert('Sync', res.message);
      } else if (res && res.message === 'No cloud businesses found.') {
        Alert.alert(
          'No Business Found',
          'Create your business profile below, or sync from your first device first.'
        );
      }
    } finally {
      setSyncingSetup(false);
    }
  };

  const navTheme = useMemo(
    () =>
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
          },
    [colorMode, c]
  );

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

  const showSidebar = Boolean(user && activeBusiness && isDesktop);

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      documentTitle={{
        formatter: (options) =>
          options?.title ? `${options.title} — SmartGST` : 'SmartGST',
      }}
      onStateChange={(state) => {
        setActiveRouteName(extractActiveRouteName(state));
      }}
    >
      <View
        style={[
          styles.rootRow,
          { backgroundColor: c.background },
        ]}
      >
        {showSidebar && activeBusiness ? (
          <View
            style={[
              styles.sidebar,
              { backgroundColor: c.surface, borderRightColor: c.border },
            ]}
          >
            <View style={styles.brandBlock}>
              <View style={[styles.brandBadge, { backgroundColor: c.primary }]}>
                <Ionicons name="receipt" size={18} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.brandTitle, { color: c.primary }]}>
                  SmartGST
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ color: c.textMuted, fontSize: 11.5 }}
                >
                  {activeBusiness.businessName}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => navigationRef.navigate('CreateInvoice')}
              style={[styles.newBillCta, { backgroundColor: c.accent }]}
            >
              <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
              <Text style={styles.newBillCtaText}>Create GST Invoice</Text>
            </TouchableOpacity>

            <View style={styles.navList}>
              {SIDEBAR_TABS.map((item) => {
                const active = activeRouteName === item.route;
                return (
                  <TouchableOpacity
                    key={item.route}
                    activeOpacity={0.75}
                    onPress={() =>
                      navigationRef.navigate('MainTabs', { screen: item.route })
                    }
                    style={[
                      styles.navItem,
                      active && { backgroundColor: c.primaryLight },
                    ]}
                  >
                    <Ionicons
                      name={active ? item.activeIcon : item.icon}
                      size={18}
                      color={active ? c.primary : c.textSecondary}
                    />
                    <Text
                      style={[
                        styles.navLabel,
                        { color: active ? c.primary : c.text },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              <View style={[styles.divider, { backgroundColor: c.border }]} />

              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => navigationRef.navigate('Payments')}
                style={[
                  styles.navItem,
                  activeRouteName === 'Payments' && {
                    backgroundColor: c.primaryLight,
                  },
                ]}
              >
                <Ionicons
                  name="wallet-outline"
                  size={18}
                  color={
                    activeRouteName === 'Payments' ? c.primary : c.textSecondary
                  }
                />
                <Text
                  style={[
                    styles.navLabel,
                    {
                      color:
                        activeRouteName === 'Payments' ? c.primary : c.text,
                    },
                  ]}
                >
                  Payments
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => navigationRef.navigate('Settings')}
                style={[
                  styles.navItem,
                  activeRouteName === 'Settings' && {
                    backgroundColor: c.primaryLight,
                  },
                ]}
              >
                <Ionicons
                  name="settings-outline"
                  size={18}
                  color={
                    activeRouteName === 'Settings' ? c.primary : c.textSecondary
                  }
                />
                <Text
                  style={[
                    styles.navLabel,
                    {
                      color:
                        activeRouteName === 'Settings' ? c.primary : c.text,
                    },
                  ]}
                >
                  Settings
                </Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.sidebarFooter, { borderTopColor: c.border }]}>
              {isCloudSyncEnabled ? (
                <TouchableOpacity
                  onPress={handleRetrySync}
                  disabled={syncingSetup}
                  style={[
                    styles.footerPill,
                    {
                      backgroundColor: cloudSessionMissing
                        ? c.dangerBg
                        : c.surfaceAlt,
                      borderColor: c.border,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      cloudSessionMissing
                        ? 'alert-circle-outline'
                        : isOnline
                          ? 'cloud-done-outline'
                          : 'cloud-offline-outline'
                    }
                    size={16}
                    color={
                      cloudSessionMissing
                        ? c.danger
                        : isOnline
                          ? c.accent
                          : c.textMuted
                    }
                  />
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      fontSize: 12,
                      fontWeight: '700',
                      color: cloudSessionMissing ? c.danger : c.textSecondary,
                    }}
                  >
                    {syncingSetup
                      ? 'Syncing...'
                      : cloudSessionMissing
                        ? 'Sync Paused'
                        : !isOnline
                          ? 'Offline'
                          : pendingSyncCount > 0
                            ? `${pendingSyncCount} Pending`
                            : 'Cloud Synced'}
                  </Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                onPress={toggleTheme}
                style={[
                  styles.footerPill,
                  { backgroundColor: c.surfaceAlt, borderColor: c.border },
                ]}
              >
                <Ionicons
                  name={colorMode === 'dark' ? 'sunny-outline' : 'moon-outline'}
                  size={16}
                  color={c.primary}
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: c.textSecondary,
                  }}
                >
                  {colorMode === 'dark' ? 'Light Mode' : 'Dark Mode'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <View style={styles.mainViewport}>
          <View
            style={[
              styles.contentFrame,
              !user && isDesktop ? styles.authDesktopWrap : null,
              user && activeBusiness && isDesktop ? styles.appDesktopWrap : null,
            ]}
          >
          {!user ? (
            <AuthStack.Navigator screenOptions={{ headerShown: false }}>
              <AuthStack.Screen
                name="Login"
                component={LoginScreen}
                options={{ title: 'Sign In' }}
              />
              <AuthStack.Screen
                name="Register"
                component={RegisterScreen}
                options={{ title: 'Register Business' }}
              />
              <AuthStack.Screen
                name="ForgotPassword"
                component={ForgotPasswordScreen}
                options={{ title: 'Reset Password' }}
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
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 14,
                        marginRight: 12,
                      }}
                    >
                      <TouchableOpacity
                        onPress={handleRetrySync}
                        disabled={syncingSetup}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Ionicons
                          name="sync-outline"
                          size={18}
                          color={c.primary}
                        />
                        <Text
                          style={{
                            color: c.primary,
                            fontWeight: '700',
                            fontSize: 13,
                          }}
                        >
                          {syncingSetup ? 'Syncing' : 'Sync'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={logout}>
                        <Ionicons
                          name="log-out-outline"
                          size={20}
                          color={c.danger}
                        />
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
              <MainStack.Screen name="MainTabs" options={{ headerShown: false }}>
                {() => <MainTabs isDesktop={isDesktop} />}
              </MainStack.Screen>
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
          </View>
        </View>
      </View>
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  rootRow: {
    flex: 1,
    flexDirection: 'row',
    width: '100%',
    height: '100%',
  },
  sidebar: {
    width: 244,
    borderRightWidth: 1,
    paddingVertical: 18,
    paddingHorizontal: 14,
    justifyContent: 'space-between',
  },
  brandBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  brandBadge: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  newBillCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: 10,
    marginBottom: 14,
  },
  newBillCtaText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13.5,
  },
  navList: {
    flex: 1,
    gap: 4,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  navLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    marginVertical: 8,
  },
  sidebarFooter: {
    borderTopWidth: 1,
    paddingTop: 12,
    gap: 8,
  },
  footerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  mainViewport: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    alignItems: 'center',
  },
  contentFrame: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  authDesktopWrap: {
    maxWidth: 540,
  },
  appDesktopWrap: {
    maxWidth: 1200,
  },
});
