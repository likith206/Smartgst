import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import {
  AppButton,
  AppCard,
  AppInput,
  StatusBadge,
} from '../../components/CommonUI';
import {
  cancelInvoice,
  getAuditLogsForInvoice,
  getInvoiceWithItems,
  getPaymentsForInvoice,
  recordPayment,
} from '../../db/repositories/invoiceRepository';
import {
  generateInvoicePdfFile,
  printInvoicePdf,
  shareInvoicePdf,
  shareInvoiceViaEmail,
  shareInvoiceViaWhatsApp,
} from '../../services/pdfService';
import { PAYMENT_MODES } from '../../constants/indianStates';
import { AuditLog, InvoiceWithItems, Payment } from '../../types/models';
import { formatDisplayDate, todayISO } from '../../utils/dateUtils';
import { amountInWordsINR, formatINR } from '../../utils/numberToWords';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'InvoiceDetail'>;

export const InvoiceDetailScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const {
    user,
    activeBusiness,
    businessSettings,
    dataRevision,
    notifyDataChanged,
  } = useApp();
  const c = theme.colors;
  const { invoiceId } = route.params;

  const [invoice, setInvoice] = useState<InvoiceWithItems | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [audits, setAudits] = useState<AuditLog[]>([]);
  const [busy, setBusy] = useState(false);

  // Record payment modal
  const [payModal, setPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('UPI');
  const [payRef, setPayRef] = useState('');

  // Cancel modal
  const [cancelModal, setCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    Promise.all([
      getInvoiceWithItems(activeBusiness.id, invoiceId),
      getPaymentsForInvoice(activeBusiness.id, invoiceId),
      getAuditLogsForInvoice(activeBusiness.id, invoiceId),
    ]).then(([inv, pays, logs]) => {
      if (!active) return;
      setInvoice(inv);
      setPayments(pays);
      setAudits(logs);
      if (inv) setPayAmount(String(inv.balanceDue));
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, invoiceId, dataRevision]);

  const runPdfAction = async (
    action: 'download' | 'print' | 'whatsapp' | 'email' | 'share'
  ) => {
    if (!invoice || !activeBusiness || !businessSettings) return;
    setBusy(true);
    try {
      if (action === 'print') {
        await printInvoicePdf(invoice, activeBusiness, businessSettings);
        return;
      }
      const pdfUri = await generateInvoicePdfFile(
        invoice,
        activeBusiness,
        businessSettings
      );
      if (action === 'download') {
        Alert.alert(
          'Invoice PDF Generated',
          `Saved to app documents as ${invoice.invoiceNumber}.pdf`,
          [
            {
              text: 'Share / Save Copy',
              onPress: () => shareInvoicePdf(pdfUri, invoice.invoiceNumber),
            },
            { text: 'OK' },
          ]
        );
      } else if (action === 'whatsapp') {
        await shareInvoiceViaWhatsApp(invoice, activeBusiness, pdfUri);
      } else if (action === 'email') {
        await shareInvoiceViaEmail(invoice, activeBusiness, pdfUri);
      } else {
        await shareInvoicePdf(pdfUri, invoice.invoiceNumber);
      }
    } catch (err: any) {
      Alert.alert('PDF Error', err?.message || 'Unable to process PDF.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async () => {
    if (!activeBusiness || !invoice) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      Alert.alert('Invalid Amount', 'Enter a valid payment amount.');
      return;
    }
    try {
      await recordPayment(activeBusiness.id, invoice.id, user?.id ?? null, {
        amount: amt,
        paymentMode: payMode,
        paymentDate: todayISO(),
        referenceNumber: payRef,
      });
      setPayModal(false);
      setPayRef('');
      notifyDataChanged();
      Alert.alert('Payment Recorded', `Recorded ${formatINR(amt)} via ${payMode}.`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not record payment.');
    }
  };

  const handleSendReminder = async () => {
    if (!invoice || !activeBusiness) return;
    const text = `Dear ${invoice.customerName}, gentle reminder for Invoice ${invoice.invoiceNumber} dated ${formatDisplayDate(invoice.invoiceDate)} from ${activeBusiness.businessName}. Balance due: ${formatINR(invoice.balanceDue)}. Thank you!`;
    const phone = (invoice.customerPhone || '').replace(/\D/g, '');
    const waUrl =
      phone.length === 10
        ? `whatsapp://send?phone=91${phone}&text=${encodeURIComponent(text)}`
        : `whatsapp://send?text=${encodeURIComponent(text)}`;
    const canWa = await Linking.canOpenURL(waUrl);
    if (canWa) {
      await Linking.openURL(waUrl);
    } else if (phone) {
      await Linking.openURL(`sms:${phone}?body=${encodeURIComponent(text)}`);
    } else {
      Alert.alert('Payment Reminder', text);
    }
  };

  const handleCancelInvoice = async () => {
    if (!invoice || !activeBusiness) return;
    try {
      await cancelInvoice(
        activeBusiness.id,
        invoice.id,
        user?.id ?? null,
        cancelReason || 'Cancelled by owner'
      );
      setCancelModal(false);
      notifyDataChanged();
      Alert.alert(
        'Invoice Cancelled',
        'Invoice marked as cancelled and linked product stock restored.'
      );
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not cancel invoice.');
    }
  };

  if (!invoice) {
    return (
      <View style={[styles.center, { backgroundColor: c.background }]}>
        <Text style={{ color: c.textMuted }}>Loading invoice...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={styles.scroll}
    >
      {/* Header Summary Card */}
      <AppCard>
        <View style={styles.rowBetween}>
          <View>
            <Text style={[styles.invNo, { color: c.primary }]}>
              {invoice.invoiceNumber}
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 12.5 }}>
              Date: {formatDisplayDate(invoice.invoiceDate)}
            </Text>
          </View>
          {invoice.isCancelled ? (
            <StatusBadge label="Cancelled" tone="danger" />
          ) : null}
        </View>

        <View style={[styles.custBox, { borderTopColor: c.border }]}>
          <Text style={{ fontWeight: '700', color: c.text, fontSize: 16 }}>
            {invoice.customerName}
          </Text>
          {invoice.customerGstin ? (
            <Text style={{ color: c.primary, fontSize: 12.5, fontWeight: '600' }}>
              GSTIN: {invoice.customerGstin}
              {invoice.customerPan ? ` • PAN: ${invoice.customerPan}` : ''}
            </Text>
          ) : null}
          {!invoice.consigneeSameAsBuyer && (invoice.consigneeName || invoice.consigneeAddress) ? (
            <Text style={{ color: c.textSecondary, fontSize: 12, marginTop: 2 }}>
              Shipped To: {invoice.consigneeName || invoice.customerName}
              {invoice.consigneeAddress ? ` — ${invoice.consigneeAddress}` : ''}
            </Text>
          ) : null}
          <Text style={{ color: c.textSecondary, fontSize: 12.5 }}>
            Place of Supply: {invoice.placeOfSupply} ({invoice.placeOfSupplyCode}) &bull;{' '}
            {invoice.supplyType === 'intra_state'
              ? 'Intra-State (CGST+SGST)'
              : 'Inter-State (IGST)'}
          </Text>
          {invoice.deliveryMode || invoice.vehicleNumber || invoice.ewayBillNumber ? (
            <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>
              {invoice.deliveryMode ? `Delivery: ${invoice.deliveryMode}` : ''}
              {invoice.vehicleNumber ? ` • Vehicle: ${invoice.vehicleNumber}` : ''}
              {invoice.ewayBillNumber ? ` • E-Way Bill: ${invoice.ewayBillNumber}` : ''}
            </Text>
          ) : null}
        </View>

        <View style={[styles.amountStrip, { backgroundColor: c.primaryLight }]}>
          <View>
            <Text style={{ color: c.textSecondary, fontSize: 11.5 }}>
              Final Payable Amount
            </Text>
            <Text style={{ color: c.primary, fontSize: 20, fontWeight: '800' }}>
              {formatINR(invoice.finalAmount)}
            </Text>
          </View>
          <StatusBadge
            label={
              invoice.supplyType === 'intra_state'
                ? 'CGST + SGST'
                : 'IGST'
            }
            tone="info"
          />
        </View>
      </AppCard>

      {/* PDF, Print & Share Actions */}
      <AppCard>
        <Text style={[styles.secTitle, { color: c.text }]}>
          PDF, Print & Share
        </Text>
        <View style={styles.actionGrid}>
          <AppButton
            title="Preview & Templates"
            icon="document-text-outline"
            variant="primary"
            compact
            style={{ flex: 1 }}
            onPress={() =>
              navigation.navigate('InvoicePreview', { invoiceId: invoice.id })
            }
          />
          <AppButton
            title="Download PDF"
            icon="download-outline"
            variant="outline"
            compact
            loading={busy}
            style={{ flex: 1 }}
            onPress={() => runPdfAction('download')}
          />
        </View>
        <View style={[styles.actionGrid, { marginTop: 8 }]}>
          <AppButton
            title="WhatsApp"
            icon="logo-whatsapp"
            variant="accent"
            compact
            loading={busy}
            style={{ flex: 1 }}
            onPress={() => runPdfAction('whatsapp')}
          />
          <AppButton
            title="Print"
            icon="print-outline"
            variant="outline"
            compact
            loading={busy}
            style={{ flex: 1 }}
            onPress={() => runPdfAction('print')}
          />
          <AppButton
            title="Email"
            icon="mail-outline"
            variant="outline"
            compact
            loading={busy}
            style={{ flex: 1 }}
            onPress={() => runPdfAction('email')}
          />
        </View>
      </AppCard>

      {/* Line Items Breakdown */}
      <AppCard>
        <Text style={[styles.secTitle, { color: c.text }]}>
          Items ({invoice.items.length})
        </Text>
        {invoice.items.map((it, idx) => (
          <View
            key={it.id}
            style={[styles.itemRow, { borderBottomColor: c.border }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontWeight: '700' }}>
                {idx + 1}. {it.productName}
              </Text>
              <Text style={{ color: c.textSecondary, fontSize: 12 }}>
                {it.quantity} {it.unit} x {formatINR(it.unitPrice)} | HSN:{' '}
                {it.hsnSacCode || '-'}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
                Taxable: {formatINR(it.taxableValue)} • GST {it.gstRate}% (
                {invoice.supplyType === 'intra_state'
                  ? `CGST ${formatINR(it.cgstAmount)} + SGST ${formatINR(it.sgstAmount)}`
                  : `IGST ${formatINR(it.igstAmount)}`}
                )
              </Text>
            </View>
            <Text style={{ color: c.primary, fontWeight: '800' }}>
              {formatINR(it.lineTotal)}
            </Text>
          </View>
        ))}

        <View style={{ marginTop: 10 }}>
          <View style={styles.totLine}>
            <Text style={{ color: c.textSecondary }}>Subtotal</Text>
            <Text style={{ color: c.text }}>{formatINR(invoice.subtotal)}</Text>
          </View>
          {invoice.totalDiscount > 0 ? (
            <View style={styles.totLine}>
              <Text style={{ color: c.textSecondary }}>Discount</Text>
              <Text style={{ color: c.danger }}>
                -{formatINR(invoice.totalDiscount)}
              </Text>
            </View>
          ) : null}
          <View style={styles.totLine}>
            <Text style={{ color: c.textSecondary }}>Taxable Value</Text>
            <Text style={{ color: c.text, fontWeight: '700' }}>
              {formatINR(invoice.taxableValue)}
            </Text>
          </View>
          {invoice.supplyType === 'intra_state' ? (
            <>
              <View style={styles.totLine}>
                <Text style={{ color: c.textSecondary }}>CGST</Text>
                <Text style={{ color: c.text }}>
                  {formatINR(invoice.cgstTotal)}
                </Text>
              </View>
              <View style={styles.totLine}>
                <Text style={{ color: c.textSecondary }}>SGST</Text>
                <Text style={{ color: c.text }}>
                  {formatINR(invoice.sgstTotal)}
                </Text>
              </View>
            </>
          ) : (
            <View style={styles.totLine}>
              <Text style={{ color: c.textSecondary }}>IGST</Text>
              <Text style={{ color: c.text }}>
                {formatINR(invoice.igstTotal)}
              </Text>
            </View>
          )}
          <View style={styles.totLine}>
            <Text style={{ color: c.textSecondary }}>Round Off</Text>
            <Text style={{ color: c.text }}>{invoice.roundOff.toFixed(2)}</Text>
          </View>
          <Text style={{ color: c.textMuted, fontSize: 11.5, marginTop: 6 }}>
            {amountInWordsINR(invoice.finalAmount)}
          </Text>
        </View>
      </AppCard>

      {/* Invoice Management & Audit History */}
      <AppCard>
        <Text style={[styles.secTitle, { color: c.text }]}>
          Manage Invoice
        </Text>
        <View style={styles.actionGrid}>
          <AppButton
            title="Duplicate"
            icon="copy-outline"
            variant="outline"
            compact
            style={{ flex: 1 }}
            onPress={() =>
              navigation.navigate('CreateInvoice', {
                duplicateFromId: invoice.id,
              })
            }
          />
          {!invoice.isCancelled ? (
            <AppButton
              title="Edit"
              icon="create-outline"
              variant="outline"
              compact
              style={{ flex: 1 }}
              onPress={() =>
                navigation.navigate('CreateInvoice', {
                  editInvoiceId: invoice.id,
                })
              }
            />
          ) : null}
        </View>
        {!invoice.isCancelled ? (
          <AppButton
            title="Cancel Invoice & Restore Stock"
            icon="close-circle-outline"
            variant="danger"
            compact
            style={{ marginTop: 8 }}
            onPress={() => setCancelModal(true)}
          />
        ) : (
          <Text style={{ color: c.danger, marginTop: 8, fontWeight: '600' }}>
            Cancelled Reason: {invoice.cancelReason || 'Cancelled'}
          </Text>
        )}
      </AppCard>

      <AppCard>
        <Text style={[styles.secTitle, { color: c.text }]}>
          Audit Trail ({audits.length})
        </Text>
        {audits.map((a) => (
          <View key={a.id} style={{ paddingVertical: 5 }}>
            <Text style={{ color: c.text, fontWeight: '700', fontSize: 12.5 }}>
              {a.action} &bull; {formatDisplayDate(a.createdAt)}
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 11.5 }} numberOfLines={2}>
              {a.newData}
            </Text>
          </View>
        ))}
      </AppCard>

      {/* Record Payment Modal */}
      <Modal visible={payModal} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                Record Payment
              </Text>
              <TouchableOpacity onPress={() => setPayModal(false)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>
            <AppInput
              label="Amount Received (Rs.)"
              required
              value={payAmount}
              onChangeText={setPayAmount}
              keyboardType="decimal-pad"
            />
            <Text style={{ color: c.textSecondary, fontWeight: '600', marginBottom: 6 }}>
              Payment Method
            </Text>
            <View style={styles.chipsWrap}>
              {PAYMENT_MODES.map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setPayMode(m)}
                  style={[
                    styles.modeChip,
                    {
                      backgroundColor:
                        payMode === m ? c.primary : c.surfaceAlt,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: payMode === m ? '#FFFFFF' : c.text,
                      fontWeight: '700',
                      fontSize: 12,
                    }}
                  >
                    {m}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <AppInput
              label="Transaction / UTR / Cheque Ref (Optional)"
              value={payRef}
              onChangeText={setPayRef}
              placeholder="e.g. UPI/42389012"
            />
            <AppButton
              title="Save Payment"
              variant="accent"
              onPress={handleRecordPayment}
            />
          </View>
        </View>
      </Modal>

      {/* Cancel Invoice Modal */}
      <Modal visible={cancelModal} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.danger, marginBottom: 8 }]}>
              Cancel Invoice {invoice.invoiceNumber}
            </Text>
            <Text style={{ color: c.textSecondary, marginBottom: 12 }}>
              This marks the invoice as cancelled in the audit trail and restores product stock automatically.
            </Text>
            <AppInput
              label="Cancellation Reason"
              required
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="e.g. Order cancelled by customer"
            />
            <View style={styles.actionGrid}>
              <AppButton
                title="Keep Invoice"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => setCancelModal(false)}
              />
              <AppButton
                title="Confirm Cancel"
                variant="danger"
                style={{ flex: 1 }}
                onPress={handleCancelInvoice}
              />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 14, paddingBottom: 32 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  invNo: { fontSize: 19, fontWeight: '800' },
  custBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  amountStrip: {
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  secTitle: { fontSize: 15.5, fontWeight: '800', marginBottom: 10 },
  actionGrid: { flexDirection: 'row', gap: 8 },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  totLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 10 },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  modeChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },
});
