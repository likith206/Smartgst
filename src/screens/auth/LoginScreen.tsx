import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebAlert as Alert } from '../../utils/webAlert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import {
  loginUser,
  resendVerificationEmail,
} from '../../db/repositories/authRepository';
import { validateEmail } from '../../utils/validators';
import { AuthStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export const LoginScreen: React.FC<Props> = ({ navigation }) => {
  const { theme, colorMode, toggleTheme } = useTheme();
  const { setSessionUser } = useApp();
  const c = theme.colors;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsEmailConfirm, setNeedsEmailConfirm] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async () => {
    setError('');
    setNeedsEmailConfirm(false);
    const emailCheck = validateEmail(email, true);
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Invalid email');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      const user = await loginUser(email, password);
      await setSessionUser(user);
    } catch (err: any) {
      const msg = err?.message || 'Unable to sign in. Check your credentials.';
      if (err?.code === 'EMAIL_NOT_CONFIRMED' || /not confirmed/i.test(msg)) {
        setNeedsEmailConfirm(true);
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    const emailCheck = validateEmail(email, true);
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Enter a valid email address.');
      return;
    }
    setResending(true);
    try {
      await resendVerificationEmail(email);
      Alert.alert(
        'Verification Sent',
        'Check your inbox for the verification link.'
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to resend verification email.');
    } finally {
      setResending(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topRow}>
            <View style={styles.brandRow}>
              <View style={[styles.logoBox, { backgroundColor: c.primary }]}>
                <Ionicons name="receipt-outline" size={26} color="#FFFFFF" />
              </View>
              <Text style={[styles.appName, { color: c.primary }]}>
                SmartGST
              </Text>
            </View>
            <TouchableOpacity
              onPress={toggleTheme}
              style={[styles.themeBtn, { borderColor: c.border, backgroundColor: c.surface }]}
            >
              <Ionicons
                name={colorMode === 'dark' ? 'sunny-outline' : 'moon-outline'}
                size={20}
                color={c.text}
              />
            </TouchableOpacity>
          </View>

          <AppCard style={styles.card}>
            <Text style={[styles.heading, { color: c.text }]}>Sign in</Text>

            {error ? (
              <View style={[styles.errBox, { backgroundColor: c.dangerBg }]}>
                <Ionicons name="alert-circle" size={18} color={c.danger} />
                <Text style={[styles.errText, { color: c.danger }]}>{error}</Text>
              </View>
            ) : null}

            <AppInput
              label="Email"
              required
              value={email}
              onChangeText={setEmail}
              placeholder="owner@yourshop.in"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View>
              <AppInput
                label="Password"
                required
                value={password}
                onChangeText={setPassword}
                placeholder="Enter password"
                secureTextEntry={!showPassword}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((v) => !v)}
                style={styles.eyeBtn}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={c.textMuted}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => navigation.navigate('ForgotPassword')}
              style={styles.forgotLink}
            >
              <Text style={{ color: c.primary, fontWeight: '600', fontSize: 13.5 }}>
                Forgot Password?
              </Text>
            </TouchableOpacity>

            <AppButton
              title="Login"
              icon="log-in-outline"
              onPress={handleLogin}
              loading={loading}
              variant="primary"
            />

            {needsEmailConfirm ? (
              <AppButton
                title="Resend Verification Email"
                icon="mail-outline"
                onPress={handleResendVerification}
                loading={resending}
                variant="outline"
                compact
                style={{ marginTop: 10 }}
              />
            ) : null}
          </AppCard>

          <View style={styles.footer}>
            <Text style={{ color: c.textSecondary, fontSize: 14 }}>
              New to SmartGST?{' '}
            </Text>
            <TouchableOpacity onPress={() => navigation.navigate('Register')}>
              <Text style={{ color: c.accent, fontWeight: '700', fontSize: 14.5 }}>
                Register Business
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flexGrow: 1, padding: 20, justifyContent: 'center' },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 22,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appName: { fontSize: 22, fontWeight: '800' },
  themeBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { padding: 18 },
  heading: { fontSize: 20, fontWeight: '700', marginBottom: 14 },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
    gap: 8,
  },
  errText: { fontSize: 13, fontWeight: '600', flex: 1 },
  eyeBtn: { position: 'absolute', right: 12, top: 36 },
  forgotLink: { alignSelf: 'flex-end', marginBottom: 16, marginTop: -2 },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18,
  },
});
