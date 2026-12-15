import React, { useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import { updateUserProfile } from '../../db/repositories/authRepository';
import { validatePhone } from '../../utils/validators';
import {
  exportFullBackupJson,
  restoreBackupFromJson,
} from '../../services/exportService';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'Settings'>;

export const SettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { theme, colorMode, toggleTheme } = useTheme();
  const {
    user,
    activeBusiness,
    isOnline,
    isCloudSyncEnabled,
    cloudSessionMissing,
    pendingSyncCount,
    triggerSync,
    refreshBusinessData,
    logout,
  } = useApp();
  const c = theme.colors;

  const [ownerName, setOwnerName] = useState(user?.ownerName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [syncing, setSyncing] = useState(false);

  const handleSaveUser = async () => {
    if (!user) return;
    if (!ownerName.trim()) {
      Alert.alert('Validation', 'Owner name cannot be empty.');
      return;
    }
    const phoneCheck = validatePhone(phone, false);
    if (!phoneCheck.valid) {
      Alert.alert('Validation', phoneCheck.error || 'Enter a valid phone number.');
      return;
    }
    await updateUserProfile(user.id, {
      ownerName,
      phone: phoneCheck.normalized ?? phone,
    });
    await refreshBusinessData();
    Alert.alert('Saved', 'User profile updated.');
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await triggerSync();
      if (res) {
        Alert.alert('Sync Status', res.message);
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleBackup = async () => {
    if (!activeBusiness) return;
    try {
      await exportFullBackupJson(activeBusiness.id);
      Alert.alert('Backup Created', 'Backup exported.');
    } catch {
      Alert.alert('Backup Failed', 'Could not export backup.');
    }
  };

  const handleRestore = async () => {
    if (!user) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets[0]?.uri) return;
      const asset = res.assets[0];
      if (asset.size && asset.size > 10 * 1024 * 1024) {
        Alert.alert('Restore Failed', 'Backup file exceeds the 10 MB limit.');
        return;
      }
      const content = await FileSystem.readAsStringAsync(asset.uri);
      await restoreBackupFromJson(content, user.id);
      await refreshBusinessData();
      Alert.alert('Restored', 'Backup restored.');
    } catch (err: any) {
      const msg =
        err?.message && !String(err.message).includes('/')
          ? err.message
          : 'Invalid or corrupted backup file.';
      Alert.alert('Restore Failed', msg);
    }
  };

  const confirmCloudReauth = () => {
    Alert.alert(
      'Sign In to Cloud',
      'Local data stays on this device. Sign in with your verified email to resume sync.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign In', onPress: logout },
      ]
    );
  };

  const confirmLogout = () => {
    Alert.alert('Logout', 'Log out of your account?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Logout', style: 'destructive', onPress: logout },
    ]);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={styles.scroll}
    >
      {/* Business & Billing Config */}
      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          Business &amp; GST
        </Text>
        {[
          {
            title: 'Business Profiles',
            sub: activeBusiness?.businessName || 'Manage profiles',
            icon: 'business-outline' as const,
            onPress: () => navigation.navigate('BusinessProfiles'),
          },
          {
            title: 'GST Settings',
            sub: 'Slabs, custom rates, round-off',
            icon: 'calculator-outline' as const,
            onPress: () => navigation.navigate('GstSettings'),
          },
          {
            title: 'Invoice, Bank & Signature',
            sub: 'Prefix, template, bank, signature',
            icon: 'document-text-outline' as const,
            onPress: () => navigation.navigate('InvoiceSettings'),
          },
          {
            title: 'Payments & Dues',
            sub: 'Pending dues & history',
            icon: 'wallet-outline' as const,
            onPress: () => navigation.navigate('Payments'),
          },
        ].map((item) => (
          <TouchableOpacity
            key={item.title}
            onPress={item.onPress}
            style={[styles.navRow, { borderBottomColor: c.border }]}
          >
            <View style={[styles.iconCircle, { backgroundColor: c.primaryLight }]}>
              <Ionicons name={item.icon} size={20} color={c.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
                {item.title}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12 }}>{item.sub}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
          </TouchableOpacity>
        ))}
      </AppCard>

      {/* Appearance */}
      <AppCard>
        <View style={styles.rowBetween}>
          <View>
            <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
              Dark Mode
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>
              App theme
            </Text>
          </View>
          <Switch value={colorMode === 'dark'} onValueChange={toggleTheme} />
        </View>
      </AppCard>

      {/* Offline & Cloud Sync */}
      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          Cloud Sync
        </Text>
        <Text style={{ color: c.textSecondary, fontSize: 13, marginBottom: 10 }}>
          Connection: {isOnline ? 'Online' : 'Offline'} &bull; Pending records:{' '}
          {pendingSyncCount}
        </Text>
        {isCloudSyncEnabled && cloudSessionMissing ? (
          <View style={[styles.syncWarnBox, { backgroundColor: c.warningBg }]}>
            <Text style={{ color: c.warning, fontSize: 12.5, fontWeight: '700', marginBottom: 8 }}>
              Cloud Sync Paused — Sign in again after email verification to sync across devices.
            </Text>
            <AppButton
              title="Sign In to Cloud"
              icon="log-in-outline"
              variant="primary"
              compact
              onPress={confirmCloudReauth}
            />
          </View>
        ) : (
          <AppButton
            title="Sync Now"
            icon="sync-outline"
            variant="outline"
            compact
            loading={syncing}
            onPress={handleSync}
          />
        )}
      </AppCard>

      {/* Backup & Restore */}
      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          Backup & Restore
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <AppButton
            title="Export Backup"
            icon="cloud-download-outline"
            variant="outline"
            compact
            style={{ flex: 1 }}
            onPress={handleBackup}
          />
          <AppButton
            title="Restore File"
            icon="cloud-upload-outline"
            variant="outline"
            compact
            style={{ flex: 1 }}
            onPress={handleRestore}
          />
        </View>
      </AppCard>

      {/* User Profile */}
      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          User Profile ({user?.email})
        </Text>
        <AppInput
          label="Owner Name"
          value={ownerName}
          onChangeText={setOwnerName}
        />
        <AppInput
          label="Phone Number"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <AppButton
          title="Save User Profile"
          variant="primary"
          compact
          onPress={handleSaveUser}
        />
      </AppCard>

      <AppButton
        title="Logout"
        icon="log-out-outline"
        variant="danger"
        onPress={confirmLogout}
        style={{ marginTop: 4 }}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 34 },
  secTitle: { fontSize: 15.5, fontWeight: '800', marginBottom: 10 },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  syncWarnBox: {
    padding: 10,
    borderRadius: 10,
  },
});
