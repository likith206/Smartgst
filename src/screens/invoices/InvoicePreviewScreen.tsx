import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton } from '../../components/CommonUI';
import { getInvoiceWithItems } from '../../db/repositories/invoiceRepository';
import { updateBusinessSettings } from '../../db/repositories/businessRepository';
import {
  generateInvoicePdfFile,
  printInvoicePdf,
  shareInvoicePdf,
  shareInvoiceViaWhatsApp,
} from '../../services/pdfService';
import { InvoiceTemplateType, InvoiceWithItems } from '../../types/models';
import { amountInWordsINR } from '../../utils/numberToWords';
import { round2 } from '../../utils/gstCalculator';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'InvoicePreview'>;

const TEMPLATES: { key: InvoiceTemplateType; label: string }[] = [
  { key: 'classic', label: 'Simple Tax Bill' },
  { key: 'standard', label: 'GST Blue Grid' },
  { key: 'modern', label: 'Modern Green' },
  { key: 'compact', label: 'Compact Bill' },
];

function dotDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : iso;
}

export const InvoicePreviewScreen: React.FC<Props> = ({ route }) => {
  const { theme } = useTheme();
  const { activeBusiness, businessSettings, refreshBusinessData } = useApp();
  const c = theme.colors;
  const { invoiceId } = route.params;

  const [invoice, setInvoice] = useState<InvoiceWithItems | null>(null);
  const [template, setTemplate] = useState<InvoiceTemplateType>(
    route.params.template || businessSettings?.invoiceTemplate || 'classic'
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!activeBusiness) return;
    getInvoiceWithItems(activeBusiness.id, invoiceId).then(setInvoice);
  }, [activeBusiness, invoiceId]);

  const handleTemplateSelect = async (tpl: InvoiceTemplateType) => {
    setTemplate(tpl);
    if (activeBusiness) {
      await updateBusinessSettings(activeBusiness.id, {
        invoiceTemplate: tpl,
      });
      await refreshBusinessData();
    }
  };

  const handleAction = async (type: 'download' | 'print' | 'whatsapp') => {
    if (!invoice || !activeBusiness || !businessSettings) return;
    setBusy(true);
    try {
      if (type === 'print') {
        await printInvoicePdf(invoice, activeBusiness, businessSettings, template);
        return;
      }
      const uri = await generateInvoicePdfFile(
        invoice,
        activeBusiness,
        businessSettings,
        template
      );
      if (type === 'download') {
        Alert.alert('PDF Saved', `${invoice.invoiceNumber}.pdf is ready.`, [
          {
            text: 'Share / Open',
            onPress: () => shareInvoicePdf(uri, invoice.invoiceNumber),
          },
          { text: 'Done' },
        ]);
      } else {
        await shareInvoiceViaWhatsApp(invoice, activeBusiness, uri);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'PDF generation failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!invoice || !activeBusiness || !businessSettings) {
    return (
      <View style={[styles.center, { backgroundColor: c.background }]}>
        <Text style={{ color: c.textMuted }}>Loading preview...</Text>
      </View>
    );
  }

  const isIntra = invoice.supplyType === 'intra_state';

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {/* Template Switcher */}
      <View
        style={[
          styles.tplBar,
          { backgroundColor: c.surface, borderBottomColor: c.border },
        ]}
      >
        {TEMPLATES.map((t) => {
          const active = template === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => handleTemplateSelect(t.key)}
              style={[
                styles.tplChip,
                {
                  backgroundColor: active ? c.primary : c.surfaceAlt,
                  borderColor: active ? c.primary : c.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? '#FFFFFF' : c.text,
                  fontWeight: '700',
                  fontSize: 12,
                }}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Boxed Simple Tax Invoice Preview */}
      <ScrollView contentContainerStyle={styles.sheetWrap}>
        <Text style={styles.origTag}>ORIGINAL FOR BUYER</Text>
        <View style={styles.paperBox}>
          <View style={styles.titleBar}>
            <Text style={styles.titleBarText}>TAX INVOICE</Text>
          </View>

          <View style={styles.brandRow}>
            {activeBusiness.logoUri ? (
              <View style={styles.logoCol}>
                <Image
                  source={{ uri: activeBusiness.logoUri }}
                  style={styles.logo}
                />
              </View>
            ) : null}
            <View style={styles.bizCol}>
              <Text style={styles.bizName}>{activeBusiness.businessName}</Text>
              <Text style={styles.bizMeta}>{activeBusiness.address}</Text>
              <Text style={styles.bizMeta}>
                State: {activeBusiness.state} ({activeBusiness.stateCode}) | Call:{' '}
                {activeBusiness.phone}
              </Text>
              {activeBusiness.email ? (
                <Text style={styles.bizMeta}>e-Mail: {activeBusiness.email}</Text>
              ) : null}
            </View>
          </View>

          <View style={styles.gstStrip}>
            <Text style={styles.gstText}>
              GSTIN No. : {activeBusiness.gstin || 'Unregistered'}
            </Text>
          </View>

          <View style={styles.metaRow}>
            <Text style={[styles.metaCell, { flex: 1.2, borderRightWidth: 1 }]}>
              Mode of Despatch :{' '}
              <Text style={styles.bold}>{invoice.deliveryMode || '-'}</Text>
            </Text>
            <Text style={[styles.metaCell, { flex: 1, borderRightWidth: 1 }]}>
              INVOICE No. :{' '}
              <Text style={styles.bold}>{invoice.invoiceNumber}</Text>
            </Text>
            <Text style={[styles.metaCell, { flex: 0.9 }]}>
              DATE :{' '}
              <Text style={styles.bold}>{dotDate(invoice.invoiceDate)}</Text>
            </Text>
          </View>

          <View style={styles.metaRow}>
            <Text style={[styles.metaCell, { flex: 1.2, borderRightWidth: 1 }]}>
              Vehicle No. :{' '}
              <Text style={styles.bold}>{invoice.vehicleNumber || '-'}</Text>
            </Text>
            <Text style={[styles.metaCell, { flex: 1.9 }]}>
              Place of Supply :{' '}
              <Text style={styles.bold}>
                {invoice.placeOfSupply} ({invoice.placeOfSupplyCode})
              </Text>
            </Text>
          </View>

          <View style={styles.partyRow}>
            <View style={[styles.partyCol, { borderRightWidth: 1 }]}>
              <Text style={styles.partyLbl}>Details of Buyer:</Text>
              <Text style={styles.partyName}>{invoice.customerName}</Text>
              {invoice.customerAddress ? (
                <Text style={styles.partyAddr}>{invoice.customerAddress}</Text>
              ) : null}
              <Text style={styles.partyGst}>
                GSTIN No. : {invoice.customerGstin || '-'}
                {invoice.customerPan ? ` | PAN: ${invoice.customerPan}` : ''}
              </Text>
            </View>
            <View style={styles.partyCol}>
              <Text style={styles.partyLbl}>
                Details of Consignee/Delivery Address:
              </Text>
              <Text style={styles.partyName}>
                {!invoice.consigneeSameAsBuyer && invoice.consigneeName
                  ? invoice.consigneeName
                  : invoice.customerName}
              </Text>
              {(!invoice.consigneeSameAsBuyer
                ? invoice.consigneeAddress
                : invoice.customerAddress) ? (
                <Text style={styles.partyAddr}>
                  {!invoice.consigneeSameAsBuyer
                    ? invoice.consigneeAddress
                    : invoice.customerAddress}
                </Text>
              ) : null}
              <Text style={styles.partyGst}>
                GSTIN No. :{' '}
                {(!invoice.consigneeSameAsBuyer
                  ? invoice.consigneeGstin
                  : invoice.customerGstin) || '-'}
              </Text>
            </View>
          </View>

          <View style={styles.tableHead}>
            <Text style={[styles.th, { width: 26 }]}>SL.</Text>
            <Text style={[styles.th, { flex: 2.2, textAlign: 'left' }]}>
              PARTICULARS
            </Text>
            <Text style={[styles.th, { flex: 0.9 }]}>HSN</Text>
            <Text style={[styles.th, { flex: 0.7 }]}>UOM</Text>
            <Text style={[styles.th, { flex: 0.6 }]}>QTY</Text>
            <Text style={[styles.th, { flex: 0.8 }]}>RATE</Text>
            <Text style={[styles.th, { flex: 1.1, borderRightWidth: 0 }]}>
              AMOUNT
            </Text>
          </View>

          {invoice.items.map((it, idx) => (
            <View key={it.id} style={styles.tableRow}>
              <Text style={[styles.td, { width: 26, textAlign: 'center' }]}>
                {idx + 1}
              </Text>
              <Text
                style={[styles.td, { flex: 2.2, fontWeight: '700', textAlign: 'left' }]}
              >
                {it.productName}
              </Text>
              <Text style={[styles.td, { flex: 0.9, textAlign: 'center' }]}>
                {it.hsnSacCode || '-'}
              </Text>
              <Text style={[styles.td, { flex: 0.7, textAlign: 'center' }]}>
                {it.unit}
              </Text>
              <Text style={[styles.td, { flex: 0.6, textAlign: 'right' }]}>
                {it.quantity}
              </Text>
              <Text style={[styles.td, { flex: 0.8, textAlign: 'right' }]}>
                {round2(it.unitPrice).toFixed(0)}
              </Text>
              <Text
                style={[
                  styles.td,
                  { flex: 1.1, textAlign: 'right', fontWeight: '700', borderRightWidth: 0 },
                ]}
              >
                {it.taxableValue.toFixed(2)}
              </Text>
            </View>
          ))}

          <View style={styles.totalsSection}>
            <View style={styles.ewbCol}>
              <Text style={styles.partyAddr}>
                <Text style={styles.bold}>E Way bill No. :</Text>{' '}
                {invoice.ewayBillNumber || '-'}
              </Text>
            </View>
            <View style={styles.totCol}>
              <View style={styles.totRow}>
                <Text style={styles.totLbl}>TAXABLE VALUE</Text>
                <Text style={styles.totVal}>
                  {invoice.taxableValue.toFixed(2)}
                </Text>
              </View>
              {isIntra ? (
                <>
                  <View style={styles.totRow}>
                    <Text style={styles.totLbl}>CGST</Text>
                    <Text style={styles.totVal}>
                      {invoice.cgstTotal.toFixed(2)}
                    </Text>
                  </View>
                  <View style={styles.totRow}>
                    <Text style={styles.totLbl}>SGST</Text>
                    <Text style={styles.totVal}>
                      {invoice.sgstTotal.toFixed(2)}
                    </Text>
                  </View>
                </>
              ) : (
                <View style={styles.totRow}>
                  <Text style={styles.totLbl}>IGST</Text>
                  <Text style={styles.totVal}>
                    {invoice.igstTotal.toFixed(2)}
                  </Text>
                </View>
              )}
              <View style={styles.totRow}>
                <Text style={styles.totLbl}>ROUND OFF</Text>
                <Text style={styles.totVal}>
                  {invoice.roundOff.toFixed(2)}
                </Text>
              </View>
              <View style={[styles.totRow, { borderBottomWidth: 0 }]}>
                <Text style={[styles.totLbl, { fontSize: 11.5 }]}>
                  GRAND TOTAL
                </Text>
                <Text style={[styles.totVal, { fontSize: 11.5 }]}>
                  {invoice.finalAmount.toFixed(2)}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.wordsStrip}>
            <Text style={styles.partyAddr}>
              <Text style={styles.bold}>Total Invoice Amount in Words : </Text>
              {amountInWordsINR(invoice.finalAmount)}
            </Text>
          </View>

          <View style={styles.footerRow}>
            <View style={[styles.footerCol, { borderRightWidth: 1 }]}>
              <Text style={styles.declTitle}>DECLARATION</Text>
              <Text style={styles.smallText}>
                {businessSettings.termsAndConditions}
              </Text>
            </View>
            <View style={[styles.footerCol, { borderRightWidth: 1 }]}>
              <Text style={styles.smallText}>
                <Text style={styles.bold}>A/C No:</Text>{' '}
                {businessSettings.accountNumber || '-'}
              </Text>
              <Text style={styles.smallText}>
                <Text style={styles.bold}>Bank:</Text>{' '}
                {businessSettings.bankName || '-'}
              </Text>
              <Text style={styles.smallText}>
                <Text style={styles.bold}>IFSC:</Text>{' '}
                {businessSettings.ifscCode || '-'}
              </Text>
            </View>
            <View style={[styles.footerCol, { alignItems: 'center', justifyContent: 'space-between' }]}>
              <Text style={[styles.smallText, styles.bold, { textAlign: 'center' }]}>
                For {activeBusiness.businessName.toUpperCase()}
              </Text>
              {activeBusiness.signatureUri ? (
                <Image
                  source={{ uri: activeBusiness.signatureUri }}
                  style={styles.sig}
                />
              ) : (
                <View style={{ height: 26 }} />
              )}
              <Text style={[styles.smallText, styles.bold]}>
                Authorised Signatory
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Bottom Action Bar */}
      <View
        style={[
          styles.bottomBar,
          { backgroundColor: c.surface, borderTopColor: c.border },
        ]}
      >
        <AppButton
          title="Download"
          icon="download-outline"
          variant="outline"
          compact
          loading={busy}
          style={{ flex: 1 }}
          onPress={() => handleAction('download')}
        />
        <AppButton
          title="Print"
          icon="print-outline"
          variant="primary"
          compact
          loading={busy}
          style={{ flex: 1 }}
          onPress={() => handleAction('print')}
        />
        <AppButton
          title="WhatsApp"
          icon="logo-whatsapp"
          variant="accent"
          compact
          loading={busy}
          style={{ flex: 1.2 }}
          onPress={() => handleAction('whatsapp')}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tplBar: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    borderBottomWidth: 1,
    justifyContent: 'center',
  },
  tplChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
  },
  sheetWrap: { padding: 10, paddingBottom: 24 },
  origTag: {
    textAlign: 'right',
    fontSize: 9.5,
    fontWeight: '800',
    color: '#000000',
    marginBottom: 2,
  },
  paperBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#000000',
  },
  titleBar: {
    borderBottomWidth: 1,
    borderColor: '#000000',
    paddingVertical: 4,
    alignItems: 'center',
  },
  titleBarText: { fontSize: 12.5, fontWeight: '800', color: '#000000' },
  brandRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderColor: '#000000',
  },
  logoCol: {
    width: 72,
    padding: 6,
    borderRightWidth: 1,
    borderColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: { width: 56, height: 56, resizeMode: 'contain' },
  bizCol: { flex: 1, padding: 6, alignItems: 'center' },
  bizName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#000000',
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  bizMeta: { fontSize: 9.5, color: '#111111', textAlign: 'center' },
  gstStrip: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderColor: '#000000',
  },
  gstText: { fontSize: 10.5, fontWeight: '800', color: '#000000' },
  metaRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderColor: '#000000',
  },
  metaCell: {
    padding: 4,
    fontSize: 9.5,
    color: '#000000',
    borderColor: '#000000',
  },
  bold: { fontWeight: '800' },
  partyRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderColor: '#000000',
  },
  partyCol: {
    flex: 1,
    padding: 6,
    borderColor: '#000000',
    minHeight: 74,
  },
  partyLbl: { fontSize: 8.5, color: '#333333', marginBottom: 2 },
  partyName: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#000000',
    textTransform: 'uppercase',
  },
  partyAddr: { fontSize: 9.5, color: '#111111' },
  partyGst: { fontSize: 9.5, fontWeight: '700', color: '#000000', marginTop: 6 },
  tableHead: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderColor: '#000000',
  },
  th: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#000000',
    textAlign: 'center',
    paddingVertical: 4,
    paddingHorizontal: 3,
    borderRightWidth: 1,
    borderColor: '#000000',
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#CBD5E1',
  },
  td: {
    fontSize: 9.5,
    color: '#000000',
    paddingVertical: 4,
    paddingHorizontal: 3,
    borderRightWidth: 1,
    borderColor: '#000000',
  },
  totalsSection: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderColor: '#000000',
  },
  ewbCol: {
    flex: 1,
    padding: 6,
    borderRightWidth: 1,
    borderColor: '#000000',
  },
  totCol: { flex: 1.15 },
  totRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderBottomWidth: 1,
    borderColor: '#000000',
  },
  totLbl: { fontSize: 9.5, fontWeight: '800', color: '#000000' },
  totVal: { fontSize: 9.5, fontWeight: '700', color: '#000000' },
  wordsStrip: {
    padding: 5,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#000000',
  },
  footerRow: {
    flexDirection: 'row',
    minHeight: 74,
  },
  footerCol: {
    flex: 1,
    padding: 5,
    borderColor: '#000000',
  },
  declTitle: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#000000',
    textAlign: 'center',
    borderBottomWidth: 1,
    borderColor: '#000000',
    marginBottom: 3,
    paddingBottom: 2,
  },
  smallText: { fontSize: 8.5, color: '#111111' },
  sig: { width: 70, height: 28, resizeMode: 'contain' },
  bottomBar: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
  },
});
