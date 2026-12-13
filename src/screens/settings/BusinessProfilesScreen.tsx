import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, StatusBadge } from '../../components/CommonUI';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'BusinessProfiles'>;

export const BusinessProfilesScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const { businesses, activeBusiness, switchBusiness } = useApp();
  const c = theme.colors;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={styles.scroll}
    >
      <AppButton
        title="Add New Business Profile"
        icon="add-circle-outline"
        variant="accent"
        onPress={() => navigation.navigate('BusinessForm')}
        style={{ marginBottom: 14 }}
      />

      {businesses.map((biz) => {
        const isActive = biz.id === activeBusiness?.id;
        return (
          <AppCard
            key={biz.id}
            style={isActive ? { borderColor: c.accent, borderWidth: 2 } : undefined}
          >
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: '800', fontSize: 16 }}>
                  {biz.businessName}
                </Text>
                <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                  GSTIN: {biz.gstin || 'Unregistered'} &bull; {biz.state} ({biz.stateCode})
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  Prefix: {biz.invoicePrefix} &bull; Ph: {biz.phone}
                </Text>
              </View>
              {isActive ? <StatusBadge label="Active" tone="success" /> : null}
            </View>

            <View style={styles.btnRow}>
              {!isActive ? (
                <AppButton
                  title="Switch to This"
                  variant="primary"
                  compact
                  style={{ flex: 1 }}
                  onPress={async () => {
                    await switchBusiness(biz.id);
                    navigation.goBack();
                  }}
                />
              ) : null}
              <TouchableOpacity
                onPress={() =>
                  navigation.navigate('BusinessForm', { businessId: biz.id })
                }
                style={[styles.editPill, { borderColor: c.border }]}
              >
                <Ionicons name="create-outline" size={16} color={c.primary} />
                <Text style={{ color: c.primary, fontWeight: '700', fontSize: 13 }}>
                  Edit Profile
                </Text>
              </TouchableOpacity>
            </View>
          </AppCard>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 30 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    alignItems: 'center',
  },
  editPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
});
