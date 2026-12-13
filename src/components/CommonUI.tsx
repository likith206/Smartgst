import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { INDIAN_STATES, IndianState } from '../constants/indianStates';

interface AppButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'accent' | 'outline' | 'danger' | 'ghost';
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  compact?: boolean;
}

export const AppButton: React.FC<AppButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  style,
  compact = false,
}) => {
  const { theme } = useTheme();
  const c = theme.colors;

  const bg =
    variant === 'primary'
      ? c.primary
      : variant === 'accent'
        ? c.accent
        : variant === 'danger'
          ? c.danger
          : 'transparent';

  const borderColor =
    variant === 'outline'
      ? c.primary
      : variant === 'danger'
        ? c.danger
        : 'transparent';

  const textColor =
    variant === 'outline'
      ? c.primary
      : variant === 'ghost'
        ? c.textSecondary
        : c.white;

  return (
    <TouchableOpacity
      activeOpacity={0.78}
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        styles.button,
        compact && styles.buttonCompact,
        {
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === 'outline' ? 1.5 : 0,
          opacity: disabled || loading ? 0.6 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <>
          {icon ? (
            <Ionicons
              name={icon}
              size={compact ? 17 : 20}
              color={textColor}
              style={{ marginRight: 7 }}
            />
          ) : null}
          <Text
            style={[
              styles.buttonText,
              compact && { fontSize: 13.5 },
              { color: textColor },
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

interface AppInputProps extends TextInputProps {
  label: string;
  error?: string;
  helper?: string;
  required?: boolean;
  containerStyle?: ViewStyle;
}

export const AppInput: React.FC<AppInputProps> = ({
  label,
  error,
  helper,
  required,
  containerStyle,
  style,
  ...rest
}) => {
  const { theme } = useTheme();
  const c = theme.colors;

  return (
    <View style={[styles.inputWrap, containerStyle]}>
      <Text style={[styles.inputLabel, { color: c.textSecondary }]}>
        {label}
        {required ? <Text style={{ color: c.danger }}> *</Text> : null}
      </Text>
      <TextInput
        placeholderTextColor={c.textMuted}
        style={[
          styles.input,
          {
            backgroundColor: c.inputBg,
            color: c.text,
            borderColor: error ? c.danger : c.border,
          },
          rest.multiline && { minHeight: 76, textAlignVertical: 'top' },
          style,
        ]}
        {...rest}
      />
      {error ? (
        <Text style={[styles.inputError, { color: c.danger }]}>{error}</Text>
      ) : helper ? (
        <Text style={[styles.inputHelper, { color: c.textMuted }]}>
          {helper}
        </Text>
      ) : null}
    </View>
  );
};

export const AppCard: React.FC<{
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
}> = ({ children, style, onPress }) => {
  const { theme } = useTheme();
  const c = theme.colors;

  const content = (
    <View
      style={[
        styles.card,
        {
          backgroundColor: c.card,
          borderColor: c.border,
          shadowColor: c.shadow,
        },
        style,
      ]}
    >
      {children}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity activeOpacity={0.82} onPress={onPress}>
        {content}
      </TouchableOpacity>
    );
  }
  return content;
};

export const StatusBadge: React.FC<{
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}> = ({ label, tone }) => {
  const { theme } = useTheme();
  const c = theme.colors;
  const map = {
    success: { bg: c.successBg, fg: c.success },
    warning: { bg: c.warningBg, fg: c.warning },
    danger: { bg: c.dangerBg, fg: c.danger },
    info: { bg: c.infoBg, fg: c.info },
    neutral: { bg: c.surfaceAlt, fg: c.textSecondary },
  }[tone];

  return (
    <View style={[styles.badge, { backgroundColor: map.bg }]}>
      <Text style={[styles.badgeText, { color: map.fg }]}>{label}</Text>
    </View>
  );
};

interface StatePickerProps {
  label: string;
  selectedState: string;
  selectedCode: string;
  onSelect: (state: IndianState) => void;
  required?: boolean;
  error?: string;
}

export const StatePickerField: React.FC<StatePickerProps> = ({
  label,
  selectedState,
  selectedCode,
  onSelect,
  required,
  error,
}) => {
  const { theme } = useTheme();
  const c = theme.colors;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return INDIAN_STATES;
    return INDIAN_STATES.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.includes(q) ||
        s.shortName.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <View style={styles.inputWrap}>
      <Text style={[styles.inputLabel, { color: c.textSecondary }]}>
        {label}
        {required ? <Text style={{ color: c.danger }}> *</Text> : null}
      </Text>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => setOpen(true)}
        style={[
          styles.pickerBtn,
          {
            backgroundColor: c.inputBg,
            borderColor: error ? c.danger : c.border,
          },
        ]}
      >
        <Text
          style={{
            color: selectedState ? c.text : c.textMuted,
            fontSize: 15,
            flex: 1,
          }}
        >
          {selectedState
            ? `${selectedState} (${selectedCode})`
            : 'Select State & Code'}
        </Text>
        <Ionicons name="chevron-down" size={18} color={c.textMuted} />
      </TouchableOpacity>
      {error ? (
        <Text style={[styles.inputError, { color: c.danger }]}>{error}</Text>
      ) : null}

      <Modal visible={open} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                Select Indian State
              </Text>
              <TouchableOpacity onPress={() => setOpen(false)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search by state name or 2-digit code..."
              placeholderTextColor={c.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: c.inputBg,
                  color: c.text,
                  borderColor: c.border,
                  marginBottom: 10,
                },
              ]}
            />
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.code}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    styles.stateRow,
                    { borderBottomColor: c.border },
                    item.code === selectedCode && {
                      backgroundColor: c.primaryLight,
                    },
                  ]}
                  onPress={() => {
                    onSelect(item);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  <Text style={[styles.stateCode, { color: c.primary }]}>
                    {item.code}
                  </Text>
                  <Text style={[styles.stateName, { color: c.text }]}>
                    {item.name}
                  </Text>
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>
                    {item.shortName}
                  </Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
};

export const EmptyState: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  actionTitle?: string;
  onAction?: () => void;
}> = ({ icon, title, subtitle, actionTitle, onAction }) => {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.emptyWrap}>
      <View
        style={[
          styles.emptyIconCircle,
          { backgroundColor: c.primaryLight },
        ]}
      >
        <Ionicons name={icon} size={32} color={c.primary} />
      </View>
      <Text style={[styles.emptyTitle, { color: c.text }]}>{title}</Text>
      <Text style={[styles.emptySub, { color: c.textSecondary }]}>
        {subtitle}
      </Text>
      {actionTitle && onAction ? (
        <AppButton
          title={actionTitle}
          onPress={onAction}
          variant="accent"
          style={{ marginTop: 14, paddingHorizontal: 22 }}
          compact
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonCompact: {
    minHeight: 40,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  inputWrap: {
    marginBottom: 12,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 5,
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  inputError: {
    fontSize: 12,
    marginTop: 4,
    fontWeight: '500',
  },
  inputHelper: {
    fontSize: 11.5,
    marginTop: 4,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  pickerBtn: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    height: '78%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stateCode: {
    width: 34,
    fontWeight: '700',
    fontSize: 14,
  },
  stateName: {
    flex: 1,
    fontSize: 15,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 24,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 4,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
  },
});
