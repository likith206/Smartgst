import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { WebAlert as Alert } from '../../utils/webAlert';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import { resetUserPassword } from '../../db/repositories/authRepository';
import { isSupabaseConfigured } from '../../services/supabaseClient';
import { validateEmail } from '../../utils/validators';
import { AuthStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>;

export const ForgotPasswordScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const c = theme.colors;

  const [email, setEmail] = useState('');
  const [recoveryPin, setRecoveryPin] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  const cloudEnabled = isSupabaseConfigured();

  const handleReset = async () => {
    setError('');
    setStatusMsg('');
    const check = validateEmail(email, true);
    if (!check.valid) {
      setError(check.error!);
      return;
    }
    if (!cloudEnabled) {
      if (!recoveryPin.trim()) {
        setError('Enter the Offline Recovery PIN created during registration.');
        return;
      }
      if (newPassword.length < 8) {
        setError('New password must be at least 8 characters.');
        return;
      }
    }

    setLoading(true);
    try {
      const res = await resetUserPassword(email, recoveryPin, newPassword);
      setStatusMsg(res.message);
      if (res.mode === 'local_updated') {
        Alert.alert('Password Updated', res.message, [
          { text: 'Go to Login', onPress: () => navigation.navigate('Login') },
        ]);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color={c.text} />
          </TouchableOpacity>
          <Text style={[styles.title, { color: c.text }]}>Reset Password</Text>
        </View>

        <AppCard>
          <Text style={[styles.sub, { color: c.textSecondary }]}>
            {cloudEnabled
              ? 'Enter your email to receive a reset link.'
              : 'Enter your email, Recovery PIN, and new password.'}
          </Text>

          {error ? (
            <View style={[styles.msgBox, { backgroundColor: c.dangerBg }]}>
              <Text style={{ color: c.danger, fontWeight: '600' }}>{error}</Text>
            </View>
          ) : null}

          {statusMsg ? (
            <View style={[styles.msgBox, { backgroundColor: c.successBg }]}>
              <Text style={{ color: c.success, fontWeight: '600' }}>
                {statusMsg}
              </Text>
            </View>
          ) : null}

          <AppInput
            label="Registered Email"
            required
            value={email}
            onChangeText={setEmail}
            placeholder="owner@yourshop.in"
            keyboardType="email-address"
            autoCapitalize="none"
          />

          {!cloudEnabled ? (
            <>
              <AppInput
                label="Offline Recovery PIN"
                required
                value={recoveryPin}
                onChangeText={setRecoveryPin}
                placeholder="Enter your Recovery PIN"
                keyboardType="number-pad"
                secureTextEntry
              />

              <AppInput
                label="New Password"
                required
                value={newPassword}
                onChangeText={setNewPassword}
                placeholder="Minimum 8 characters"
                secureTextEntry
              />
            </>
          ) : null}

          <AppButton
            title="Reset Password"
            icon="key-outline"
            loading={loading}
            onPress={handleReset}
          />
        </AppCard>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  title: { fontSize: 20, fontWeight: '800' },
  sub: { fontSize: 13.5, marginBottom: 14, lineHeight: 19 },
  msgBox: { padding: 10, borderRadius: 10, marginBottom: 12 },
});
