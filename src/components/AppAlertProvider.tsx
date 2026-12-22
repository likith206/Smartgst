import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { AlertButton, AlertRequest, registerAlertListener } from '../utils/webAlert';

export const AppAlertProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { theme } = useTheme();
  const c = theme.colors;
  const [queue, setQueue] = useState<AlertRequest[]>([]);

  useEffect(() => {
    registerAlertListener((req) => {
      setQueue((prev) => [...prev, req]);
    });
    return () => registerAlertListener(null);
  }, []);

  const current = queue[0] ?? null;

  const dismissAndRun = (btn?: AlertButton) => {
    setQueue((prev) => prev.slice(1));
    if (btn?.onPress) {
      void btn.onPress();
    }
  };

  return (
    <>
      {children}
      <Modal
        visible={Boolean(current)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          const cancelBtn = current?.buttons.find((b) => b.style === 'cancel');
          dismissAndRun(cancelBtn);
        }}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            const cancelBtn = current?.buttons.find((b) => b.style === 'cancel');
            if (cancelBtn) {
              dismissAndRun(cancelBtn);
            }
          }}
        >
          <Pressable
            style={[
              styles.card,
              { backgroundColor: c.surface, borderColor: c.border },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            {current ? (
              <>
                <Text style={[styles.title, { color: c.text }]}>
                  {current.title}
                </Text>
                {current.message ? (
                  <Text style={[styles.message, { color: c.textSecondary }]}>
                    {current.message}
                  </Text>
                ) : null}
                <View style={styles.actions}>
                  {current.buttons.map((btn, idx) => {
                    const isCancel = btn.style === 'cancel';
                    const isDestructive = btn.style === 'destructive';
                    const bgColor = isCancel
                      ? c.surfaceAlt
                      : isDestructive
                        ? c.danger
                        : c.primary;
                    const textColor = isCancel ? c.text : '#FFFFFF';
                    return (
                      <TouchableOpacity
                        key={`${btn.text || 'btn'}-${idx}`}
                        activeOpacity={0.8}
                        onPress={() => dismissAndRun(btn)}
                        style={[
                          styles.btn,
                          {
                            backgroundColor: bgColor,
                            borderColor: isCancel ? c.border : bgColor,
                          },
                        ]}
                      >
                        <Text style={[styles.btnText, { color: textColor }]}>
                          {btn.text || 'OK'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 8,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 18,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 10,
  },
  btn: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minWidth: 84,
    alignItems: 'center',
  },
  btnText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
