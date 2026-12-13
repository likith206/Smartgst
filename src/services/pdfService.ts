import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { Linking, Platform } from 'react-native';
import {
  Business,
  BusinessSettings,
  InvoiceTemplateType,
  InvoiceWithItems,
} from '../types/models';
import { amountInWordsINR } from '../utils/numberToWords';
import { formatDisplayDate } from '../utils/dateUtils';
import { round2 } from '../utils/gstCalculator';

function escapeHtml(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtMoney(n: number): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(round2(n));
}

async function toImageDataUri(uri: string | null | undefined): Promise<string | null> {
  if (!uri) return null;
  const clean = uri.trim();
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(clean)) {
    return clean;
  }
  if (!clean.startsWith('file://') && !clean.startsWith('/')) {
    return null;
  }
  try {
    const base64 = await FileSystem.readAsStringAsync(clean, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const lower = clean.toLowerCase();
    const mime = lower.endsWith('.png') ? 'image/png' : 'image/jpeg';
    return `data:${mime};base64,${base64}`;
  } catch {
    return null;
  }
}

interface SlabRow {
  gstRate: number;
  taxableValue: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
}

function buildSlabs(invoice: InvoiceWithItems): SlabRow[] {
  const map = new Map<number, SlabRow>();
  for (const item of invoice.items) {
    const existing = map.get(item.gstRate);
    const tax = round2(item.cgstAmount + item.sgstAmount + item.igstAmount);
    if (existing) {
      existing.taxableValue = round2(existing.taxableValue + item.taxableValue);
      existing.cgstAmount = round2(existing.cgstAmount + item.cgstAmount);
      existing.sgstAmount = round2(existing.sgstAmount + item.sgstAmount);
      existing.igstAmount = round2(existing.igstAmount + item.igstAmount);
      existing.totalTax = round2(existing.totalTax + tax);
    } else {
      map.set(item.gstRate, {
        gstRate: item.gstRate,
        taxableValue: item.taxableValue,
        cgstRate: item.cgstRate,
        sgstRate: item.sgstRate,
        igstRate: item.igstRate,
        cgstAmount: item.cgstAmount,
        sgstAmount: item.sgstAmount,
        igstAmount: item.igstAmount,
        totalTax: tax,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.gstRate - b.gstRate);
}

function splitRupeesPaise(n: number): { rs: string; ps: string } {
  const safe = Math.abs(round2(n));
  const fixed = safe.toFixed(2);
  const [rs, ps] = fixed.split('.');
  return { rs, ps };
}

function formatDotDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '-';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function buildClassicBoxedInvoiceHtml(params: {
  invoice: InvoiceWithItems;
  business: Business;
  settings: BusinessSettings;
  logoSrc: string | null;
  sigSrc: string | null;
  slabs: SlabRow[];
}): string {
  const { invoice, business, settings, logoSrc, sigSrc, slabs } = params;
  const isIntra = invoice.supplyType === 'intra_state';
  const words = amountInWordsINR(invoice.finalAmount);

  const singleRate = slabs.length === 1 ? slabs[0].gstRate : null;
  const cgstLabel =
    singleRate !== null ? `CGST @${round2(singleRate / 2)}%` : 'CGST';
  const sgstLabel =
    singleRate !== null ? `SGST @${round2(singleRate / 2)}%` : 'SGST';
  const igstLabel = singleRate !== null ? `IGST @${singleRate}%` : 'IGST';

  const taxableSplit = splitRupeesPaise(invoice.taxableValue);
  const cgstSplit = splitRupeesPaise(invoice.cgstTotal);
  const sgstSplit = splitRupeesPaise(invoice.sgstTotal);
  const igstSplit = splitRupeesPaise(invoice.igstTotal);
  const roundSplit = splitRupeesPaise(invoice.roundOff);
  const grandSplit = splitRupeesPaise(invoice.finalAmount);

  const itemsRows = invoice.items
    .map((item, idx) => {
      const discAmt =
        item.discount > 0
          ? item.discountType === 'percent'
            ? round2((item.quantity * item.unitPrice * item.discount) / 100)
            : round2(item.discount)
          : 0;
      const lineAmt = splitRupeesPaise(item.taxableValue);
      return `
        <tr>
          <td class="c-center">${idx + 1}</td>
          <td>
            <strong>${escapeHtml(item.productName)}</strong>
            ${slabs.length > 1 ? ` <span style="font-size:9px;color:#444;">(GST ${item.gstRate}%)</span>` : ''}
          </td>
          <td class="c-center">${escapeHtml(item.hsnSacCode || '-')}</td>
          <td class="c-center">${escapeHtml(item.unit)}</td>
          <td class="c-right">${item.quantity}</td>
          <td class="c-right">${round2(item.unitPrice).toFixed(2).replace(/\.00$/, '')}</td>
          <td class="c-right">${discAmt > 0 ? discAmt.toFixed(2) : '00'}</td>
          <td class="c-right rs-col">${lineAmt.rs}</td>
          <td class="c-right ps-col">${lineAmt.ps}</td>
        </tr>`;
    })
    .join('');

  const fillerRowsCount = Math.max(0, 8 - invoice.items.length);
  const fillerRows = Array.from({ length: fillerRowsCount })
    .map(
      () => `
      <tr class="filler-row">
        <td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td class="rs-col"></td><td class="ps-col"></td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body {
    font-family: Arial, Helvetica, sans-serif;
    margin: 0 auto;
    padding: 8px;
    width: 100%;
    max-width: 190mm;
    color: #000000;
    background: #FFFFFF;
    font-size: 11px;
  }
  @media print {
    body { padding: 0; max-width: 100%; }
    .totals-grid, .footer-grid, .party-row { page-break-inside: avoid; }
  }
  .top-tag {
    text-align: right;
    font-size: 10.5px;
    font-weight: 700;
    margin-bottom: 3px;
    letter-spacing: 0.4px;
  }
  .box {
    border: 1.5px solid #000000;
    width: 100%;
    position: relative;
  }
  .watermark {
    position: fixed;
    top: 42%;
    left: 22%;
    font-size: 62px;
    font-weight: 800;
    color: rgba(185, 28, 28, 0.16);
    transform: rotate(-28deg);
    border: 4px solid rgba(185, 28, 28, 0.16);
    padding: 8px 24px;
    z-index: 10;
  }
  .title-bar {
    text-align: center;
    font-size: 13px;
    font-weight: 800;
    padding: 4px 8px;
    border-bottom: 1px solid #000000;
    letter-spacing: 0.6px;
  }
  .brand-row {
    display: flex;
    border-bottom: 1px solid #000000;
    align-items: center;
    min-height: 76px;
  }
  .brand-logo-cell {
    width: 24%;
    padding: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-right: 1px solid #000000;
  }
  .brand-logo {
    max-width: 100%;
    max-height: 62px;
    object-fit: contain;
  }
  .brand-info-cell {
    flex: 1;
    padding: 8px 12px;
    text-align: center;
  }
  .biz-title {
    font-size: 16px;
    font-weight: 800;
    text-transform: uppercase;
    margin-bottom: 2px;
  }
  .biz-sub {
    font-size: 10px;
    line-height: 1.35;
  }
  .gstin-strip {
    padding: 4px 8px;
    font-size: 11.5px;
    font-weight: 800;
    border-bottom: 1px solid #000000;
  }
  .meta-table {
    width: 100%;
    border-collapse: collapse;
    border-bottom: 1px solid #000000;
  }
  .meta-table td {
    border-right: 1px solid #000000;
    border-bottom: 1px solid #000000;
    padding: 4px 7px;
    font-size: 10.5px;
  }
  .meta-table tr:last-child td { border-bottom: none; }
  .meta-table td:last-child { border-right: none; }
  .party-row {
    display: flex;
    border-bottom: 1px solid #000000;
    min-height: 105px;
  }
  .party-col {
    flex: 1;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .party-col:first-child { border-right: 1px solid #000000; }
  .party-lbl { font-size: 9.5px; color: #222222; margin-bottom: 3px; }
  .party-name { font-size: 11.5px; font-weight: 800; text-transform: uppercase; margin-bottom: 2px; }
  .party-addr { font-size: 10px; line-height: 1.35; }
  .party-gst { font-size: 10.5px; font-weight: 700; margin-top: 8px; }
  table.items {
    width: 100%;
    border-collapse: collapse;
  }
  table.items th {
    border-bottom: 1px solid #000000;
    border-right: 1px solid #000000;
    padding: 5px 4px;
    font-size: 9.5px;
    font-weight: 800;
    text-align: center;
    background: #FFFFFF;
  }
  table.items th:last-child { border-right: none; }
  table.items td {
    border-right: 1px solid #000000;
    padding: 4px 5px;
    font-size: 10.5px;
    vertical-align: top;
  }
  table.items td:last-child { border-right: none; }
  table.items tr.filler-row td { height: 22px; }
  .c-center { text-align: center; }
  .c-right { text-align: right; }
  .rs-col { width: 62px; }
  .ps-col { width: 26px; }
  .totals-grid {
    width: 100%;
    border-collapse: collapse;
    border-top: 1px solid #000000;
  }
  .totals-grid td {
    border-top: 1px solid #000000;
    border-right: 1px solid #000000;
    padding: 4px 6px;
    font-size: 10.5px;
  }
  .totals-grid td:last-child { border-right: none; }
  .t-label { font-weight: 800; text-align: right; }
  .t-val { font-weight: 700; text-align: right; }
  .words-strip {
    border-top: 1px solid #000000;
    border-bottom: 1px solid #000000;
    padding: 5px 8px;
    font-size: 10.5px;
  }
  .footer-grid {
    display: flex;
    min-height: 108px;
  }
  .f-decl {
    flex: 1.15;
    border-right: 1px solid #000000;
    padding: 6px 8px;
    font-size: 9px;
    line-height: 1.35;
  }
  .decl-head {
    text-align: center;
    font-weight: 800;
    border-bottom: 1px solid #000000;
    margin: -6px -8px 5px -8px;
    padding: 3px 6px;
    font-size: 9.5px;
  }
  .f-bank {
    flex: 1.15;
    border-right: 1px solid #000000;
    padding: 6px 8px;
    font-size: 9.5px;
    line-height: 1.45;
  }
  .f-sign {
    flex: 1;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    text-align: center;
  }
  .sig-img {
    max-height: 44px;
    max-width: 140px;
    object-fit: contain;
    margin: 4px auto;
  }
</style>
</head>
<body>
  ${invoice.isCancelled ? '<div class="watermark">CANCELLED</div>' : ''}
  <div class="top-tag">ORIGINAL FOR BUYER</div>
  <div class="box">
    <div class="title-bar">TAX INVOICE</div>

    <div class="brand-row">
      ${
        logoSrc
          ? `<div class="brand-logo-cell"><img class="brand-logo" src="${escapeHtml(logoSrc)}" /></div>`
          : ''
      }
      <div class="brand-info-cell">
        <div class="biz-title">${escapeHtml(business.businessName)}</div>
        <div class="biz-sub">
          ${escapeHtml(business.address)}<br/>
          State: ${escapeHtml(business.state)} (${escapeHtml(business.stateCode)}) &bull; Call: ${escapeHtml(business.phone)}
          ${business.email ? `<br/>e-Mail: ${escapeHtml(business.email)}` : ''}
        </div>
      </div>
    </div>

    <div class="gstin-strip">GSTIN No. : ${escapeHtml(business.gstin || 'Unregistered')}</div>

    <table class="meta-table">
      <tr>
        <td style="width:42%;">Mode of Despatch : <strong>${escapeHtml(invoice.deliveryMode || '-')}</strong></td>
        <td style="width:32%;">INVOICE No. : <strong>${escapeHtml(invoice.invoiceNumber)}</strong></td>
        <td style="width:26%;">DATE : <strong>${formatDotDate(invoice.invoiceDate)}</strong></td>
      </tr>
      <tr>
        <td>Vehicle No. : <strong>${escapeHtml(invoice.vehicleNumber || '-')}</strong></td>
        <td colspan="2">Place of Supply : <strong>${escapeHtml(invoice.placeOfSupply)} (${escapeHtml(invoice.placeOfSupplyCode)})</strong></td>
      </tr>
    </table>

    <div class="party-row">
      <div class="party-col">
        <div>
          <div class="party-lbl">Details of Buyer:</div>
          <div class="party-name">${escapeHtml(invoice.customerName)}</div>
          <div class="party-addr">
            ${invoice.customerAddress ? `${escapeHtml(invoice.customerAddress)}<br/>` : ''}
            ${invoice.customerPhone ? `Ph: ${escapeHtml(invoice.customerPhone)}` : ''}
          </div>
        </div>
        <div class="party-gst">
          GSTIN No. : ${escapeHtml(invoice.customerGstin || '-')}
          ${invoice.customerPan ? `<br/>PAN : ${escapeHtml(invoice.customerPan)}` : ''}
        </div>
      </div>
      <div class="party-col">
        <div>
          <div class="party-lbl">Details of Consignee/Delivery Address:</div>
          <div class="party-name">${escapeHtml(!invoice.consigneeSameAsBuyer && invoice.consigneeName ? invoice.consigneeName : invoice.customerName)}</div>
          <div class="party-addr">
            ${!invoice.consigneeSameAsBuyer ? (invoice.consigneeAddress ? `${escapeHtml(invoice.consigneeAddress)}<br/>` : '') : invoice.customerAddress ? `${escapeHtml(invoice.customerAddress)}<br/>` : ''}
            ${!invoice.consigneeSameAsBuyer ? (invoice.consigneePhone ? `Ph: ${escapeHtml(invoice.consigneePhone)}` : '') : invoice.customerPhone ? `Ph: ${escapeHtml(invoice.customerPhone)}` : ''}
          </div>
        </div>
        <div class="party-gst">GSTIN No. : ${escapeHtml(!invoice.consigneeSameAsBuyer ? invoice.consigneeGstin || '-' : invoice.customerGstin || '-')}</div>
      </div>
    </div>

    <table class="items">
      <thead>
        <tr>
          <th style="width:38px;">SL.No.</th>
          <th style="text-align:left;padding-left:8px;">PARTICULARS</th>
          <th style="width:72px;">HSN CODE</th>
          <th style="width:54px;">UOM</th>
          <th style="width:44px;">QTY.</th>
          <th style="width:54px;">RATE</th>
          <th style="width:62px;">LESS:<br/>DISCOUNT</th>
          <th colspan="2" style="width:88px;">AMOUNT</th>
        </tr>
      </thead>
      <tbody>
        ${itemsRows}
        ${fillerRows}
      </tbody>
    </table>

    <table class="totals-grid">
      <tr>
        <td rowspan="5" style="width:48%;vertical-align:top;">
          <strong>E Way bill No. :</strong> ${escapeHtml(invoice.ewayBillNumber || '-')}
          ${invoice.notes ? `<div style="margin-top:8px;font-size:9.5px;"><strong>Note:</strong> ${escapeHtml(invoice.notes)}</div>` : ''}
          ${
            slabs.length > 1
              ? `<div style="margin-top:8px;font-size:9px;">
                  <strong>GST Slab Breakup:</strong><br/>
                  ${slabs
                    .map((s) =>
                      isIntra
                        ? `${s.gstRate}%: Taxable &#8377;${fmtMoney(s.taxableValue)} (CGST &#8377;${fmtMoney(s.cgstAmount)} + SGST &#8377;${fmtMoney(s.sgstAmount)})`
                        : `${s.gstRate}%: Taxable &#8377;${fmtMoney(s.taxableValue)} (IGST &#8377;${fmtMoney(s.igstAmount)})`
                    )
                    .join('<br/>')}
                </div>`
              : ''
          }
        </td>
        <td style="width:28%;font-weight:800;text-align:center;">TOTAL</td>
        <td colspan="2"></td>
      </tr>
      <tr>
        <td class="t-label">TAXABLE VALUE</td>
        <td class="t-val rs-col">${taxableSplit.rs}</td>
        <td class="t-val ps-col">${taxableSplit.ps}</td>
      </tr>
      ${
        isIntra
          ? `<tr>
              <td class="t-label">${cgstLabel}</td>
              <td class="t-val rs-col">${cgstSplit.rs}</td>
              <td class="t-val ps-col">${cgstSplit.ps}</td>
            </tr>
            <tr>
              <td class="t-label">${sgstLabel}</td>
              <td class="t-val rs-col">${sgstSplit.rs}</td>
              <td class="t-val ps-col">${sgstSplit.ps}</td>
            </tr>`
          : `<tr>
              <td class="t-label">${igstLabel}</td>
              <td class="t-val rs-col">${igstSplit.rs}</td>
              <td class="t-val ps-col">${igstSplit.ps}</td>
            </tr>`
      }
      <tr>
        <td class="t-label">ROUND OFF</td>
        <td class="t-val rs-col">${invoice.roundOff < 0 ? '-' : ''}${roundSplit.rs}</td>
        <td class="t-val ps-col">${roundSplit.ps}</td>
      </tr>
      <tr>
        <td style="border-right:1px solid #000;"></td>
        <td class="t-label" style="font-size:11.5px;">GRAND TOTAL</td>
        <td class="t-val rs-col" style="font-size:12px;">${grandSplit.rs}</td>
        <td class="t-val ps-col" style="font-size:12px;">${grandSplit.ps}</td>
      </tr>
    </table>

    <div class="words-strip">
      <strong>Total Invoice Amount in Words :</strong> ${escapeHtml(words)}
    </div>

    <div class="footer-grid">
      <div class="f-decl">
        <div class="decl-head">DECLARATION</div>
        We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.<br/>
        ${escapeHtml(settings.termsAndConditions || 'Subject to local jurisdiction.')}
      </div>
      <div class="f-bank">
        <div><strong>Account Number</strong> : ${escapeHtml(settings.accountNumber || '-')}</div>
        <div><strong>Bank Name</strong> : ${escapeHtml(settings.bankName || '-')}</div>
        <div><strong>Bank Branch IFSC</strong> : ${escapeHtml(settings.ifscCode || '-')}</div>
        ${settings.upiId ? `<div><strong>UPI ID</strong> : ${escapeHtml(settings.upiId)}</div>` : ''}
      </div>
      <div class="f-sign">
        <div style="font-weight:700;font-size:10px;">For ${escapeHtml(business.businessName.toUpperCase())}</div>
        ${sigSrc ? `<img class="sig-img" src="${escapeHtml(sigSrc)}" />` : '<div style="height:36px;"></div>'}
        <div style="font-weight:700;font-size:10px;">Authorised Signatory</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildStandardBlueGstInvoiceHtml(params: {
  invoice: InvoiceWithItems;
  business: Business;
  settings: BusinessSettings;
  logoSrc: string | null;
  sigSrc: string | null;
}): string {
  const { invoice, business, settings, logoSrc, sigSrc } = params;
  const isIntra = invoice.supplyType === 'intra_state';
  const words = amountInWordsINR(invoice.finalAmount).toUpperCase();

  const shipName =
    !invoice.consigneeSameAsBuyer && invoice.consigneeName
      ? invoice.consigneeName
      : invoice.customerName;
  const shipAddress = !invoice.consigneeSameAsBuyer
    ? invoice.consigneeAddress || invoice.customerAddress
    : invoice.customerAddress;
  const shipPhone = !invoice.consigneeSameAsBuyer
    ? invoice.consigneePhone
    : invoice.customerPhone;
  const shipGstin = !invoice.consigneeSameAsBuyer
    ? invoice.consigneeGstin
    : invoice.customerGstin;
  const shipState =
    !invoice.consigneeSameAsBuyer && invoice.consigneeState
      ? `${invoice.consigneeState} (${invoice.consigneeStateCode})`
      : `${invoice.placeOfSupply} (${invoice.placeOfSupplyCode})`;

  const totalQty = round2(
    invoice.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)
  );
  const firstUnit = invoice.items[0]?.unit || 'PCS';
  const buyerPan =
    invoice.customerPan ||
    (invoice.customerGstin && invoice.customerGstin.length >= 12
      ? invoice.customerGstin.slice(2, 12)
      : '');

  const rowsHtml = invoice.items
    .map(
      (it, idx) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td style="white-space:pre-line;"><strong>${escapeHtml(it.productName)}</strong></td>
        <td style="text-align:center;">${escapeHtml(it.hsnSacCode || '-')}</td>
        <td style="text-align:right;">${it.quantity.toFixed(2)} ${escapeHtml(it.unit)}</td>
        <td style="text-align:right;">${fmtMoney(it.unitPrice)}</td>
        <td style="text-align:right;">${fmtMoney(it.taxableValue)}</td>
        ${
          isIntra
            ? `<td style="text-align:right;">${it.cgstRate.toFixed(2)}</td>
               <td style="text-align:right;">${fmtMoney(it.cgstAmount)}</td>
               <td style="text-align:right;">${it.sgstRate.toFixed(2)}</td>
               <td style="text-align:right;">${fmtMoney(it.sgstAmount)}</td>`
            : `<td style="text-align:right;">${it.igstRate.toFixed(2)}</td>
               <td style="text-align:right;">${fmtMoney(it.igstAmount)}</td>`
        }
        <td style="text-align:right;font-weight:700;">${fmtMoney(it.lineTotal)}</td>
      </tr>`
    )
    .join('');

  const fillerRows = Array.from({ length: Math.max(0, 7 - invoice.items.length) })
    .map(
      () => `
      <tr class="filler">
        <td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td>
        ${isIntra ? '<td></td><td></td><td></td><td></td>' : '<td></td><td></td>'}
        <td></td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body {
    font-family: Arial, Helvetica, sans-serif;
    margin: 0 auto;
    padding: 8px;
    width: 100%;
    max-width: 190mm;
    color: #000000;
    font-size: 10.5px;
    background: #FFFFFF;
  }
  @media print { body { padding: 0; max-width: 100%; } }
  .top-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 10px;
  }
  .top-left { display: flex; gap: 12px; align-items: flex-start; flex: 1.4; }
  .logo { width: 64px; height: 64px; object-fit: contain; }
  .biz-name { font-size: 17px; font-weight: 800; margin-bottom: 3px; }
  .biz-addr { font-size: 10px; line-height: 1.35; color: #111; }
  .top-right { flex: 1; text-align: right; font-size: 10px; line-height: 1.45; }
  .frame { border: 1.5px solid #0F4C81; width: 100%; }
  .bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 4px 8px;
    border-bottom: 1px solid #0F4C81;
    font-weight: 800;
  }
  .grid-3 {
    display: flex;
    border-bottom: 1px solid #0F4C81;
  }
  .col-3 { flex: 1; border-right: 1px solid #0F4C81; }
  .col-3:last-child { border-right: none; }
  .col-head {
    text-align: center;
    font-size: 9.5px;
    font-weight: 700;
    padding: 3px 6px;
    border-bottom: 1px solid #0F4C81;
  }
  .col-body { padding: 6px 8px; font-size: 9.5px; line-height: 1.4; }
  .kv-row { display: flex; margin-bottom: 2px; }
  .kv-k { width: 68px; font-weight: 700; }
  .kv-v { flex: 1; }
  table.items { width: 100%; border-collapse: collapse; }
  table.items th {
    border-bottom: 1px solid #0F4C81;
    border-right: 1px solid #0F4C81;
    padding: 4px 4px;
    font-size: 9.5px;
    font-weight: 700;
    text-align: center;
  }
  table.items th:last-child, table.items td:last-child { border-right: none; }
  table.items td {
    border-right: 1px solid #0F4C81;
    padding: 4px 5px;
    font-size: 10px;
    vertical-align: top;
  }
  table.items tr.filler td { height: 20px; }
  .tot-row td {
    border-top: 1px solid #0F4C81;
    border-bottom: 1px solid #0F4C81;
    font-weight: 800;
    padding: 5px 5px;
  }
  .bottom-grid { display: flex; }
  .b-left { flex: 1.35; border-right: 1px solid #0F4C81; display: flex; flex-direction: column; }
  .b-right { flex: 1; }
  .sub-head {
    text-align: center;
    font-weight: 800;
    padding: 4px 6px;
    border-bottom: 1px solid #0F4C81;
    font-size: 10px;
  }
  .words-box {
    padding: 8px;
    border-bottom: 1px solid #0F4C81;
    font-weight: 700;
    font-size: 10px;
    text-align: center;
  }
  .terms-box {
    padding: 6px 8px;
    font-size: 9.5px;
    line-height: 1.4;
    white-space: pre-line;
    flex: 1;
  }
  .sum-line {
    display: flex;
    justify-content: space-between;
    padding: 4px 8px;
    border-bottom: 1px solid #0F4C81;
    font-size: 10px;
  }
  .sum-bold { font-weight: 800; }
  .sig-area {
    padding: 8px;
    text-align: center;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 92px;
  }
  .sig-img { max-height: 40px; max-width: 130px; object-fit: contain; margin: 4px auto; }
</style>
</head>
<body>
  <div class="top-header">
    <div class="top-left">
      ${logoSrc ? `<img class="logo" src="${escapeHtml(logoSrc)}" />` : ''}
      <div>
        <div class="biz-name">${escapeHtml(business.businessName)}</div>
        <div class="biz-addr">
          ${escapeHtml(business.address)}<br/>
          ${escapeHtml(business.state)} (${escapeHtml(business.stateCode)})
        </div>
      </div>
    </div>
    <div class="top-right">
      <div><strong>Name :</strong> ${escapeHtml(business.ownerName)}</div>
      <div><strong>Phone :</strong> ${escapeHtml(business.phone)}</div>
      ${business.email ? `<div><strong>Email :</strong> ${escapeHtml(business.email)}</div>` : ''}
    </div>
  </div>

  <div class="frame">
    <div class="bar">
      <div style="font-size:11px;">GSTIN : ${escapeHtml(business.gstin || 'Unregistered')}</div>
      <div style="font-size:13px;color:#0F4C81;">TAX INVOICE</div>
      <div style="font-size:9.5px;">ORIGINAL FOR RECIPIENT</div>
    </div>

    <div class="grid-3">
      <div class="col-3">
        <div class="col-head">Details of Buyer | Billed to :</div>
        <div class="col-body">
          <div class="kv-row"><div class="kv-k">Name</div><div class="kv-v"><strong>${escapeHtml(invoice.customerName)}</strong></div></div>
          <div class="kv-row"><div class="kv-k">Address</div><div class="kv-v">${escapeHtml(invoice.customerAddress || '-')}</div></div>
          <div class="kv-row"><div class="kv-k">Phone</div><div class="kv-v">${escapeHtml(invoice.customerPhone || '-')}</div></div>
          <div class="kv-row"><div class="kv-k">GSTIN</div><div class="kv-v">${escapeHtml(invoice.customerGstin || '-')}</div></div>
          ${buyerPan ? `<div class="kv-row"><div class="kv-k">PAN</div><div class="kv-v">${escapeHtml(buyerPan)}</div></div>` : ''}
          <div class="kv-row"><div class="kv-k">Place of Supply</div><div class="kv-v">${escapeHtml(invoice.placeOfSupply)} ( ${escapeHtml(invoice.placeOfSupplyCode)} )</div></div>
        </div>
      </div>
      <div class="col-3">
        <div class="col-head">Details of Consignee | Shipped to :</div>
        <div class="col-body">
          <div class="kv-row"><div class="kv-k">Name</div><div class="kv-v"><strong>${escapeHtml(shipName)}</strong></div></div>
          <div class="kv-row"><div class="kv-k">Address</div><div class="kv-v">${escapeHtml(shipAddress || '-')}</div></div>
          <div class="kv-row"><div class="kv-k">Country</div><div class="kv-v">India</div></div>
          <div class="kv-row"><div class="kv-k">Phone</div><div class="kv-v">${escapeHtml(shipPhone || '-')}</div></div>
          <div class="kv-row"><div class="kv-k">GSTIN</div><div class="kv-v">${escapeHtml(shipGstin || '-')}</div></div>
          <div class="kv-row"><div class="kv-k">State</div><div class="kv-v">${escapeHtml(shipState)}</div></div>
        </div>
      </div>
      <div class="col-3">
        <div class="col-body" style="padding-top:8px;">
          <div class="kv-row"><div class="kv-k" style="width:86px;">Invoice No.</div><div class="kv-v"><strong>${escapeHtml(invoice.invoiceNumber)}</strong></div></div>
          <div class="kv-row"><div class="kv-k" style="width:86px;">Invoice Date</div><div class="kv-v">${formatDisplayDate(invoice.invoiceDate)}</div></div>
          ${invoice.deliveryMode ? `<div class="kv-row"><div class="kv-k" style="width:86px;">Delivery</div><div class="kv-v">${escapeHtml(invoice.deliveryMode)}</div></div>` : ''}
          ${invoice.vehicleNumber ? `<div class="kv-row"><div class="kv-k" style="width:86px;">Vehicle Number</div><div class="kv-v">${escapeHtml(invoice.vehicleNumber)}</div></div>` : ''}
          ${invoice.ewayBillNumber ? `<div class="kv-row"><div class="kv-k" style="width:86px;">E-Way Bill No.</div><div class="kv-v">${escapeHtml(invoice.ewayBillNumber)}</div></div>` : ''}
        </div>
      </div>
    </div>

    <table class="items">
      <thead>
        <tr>
          <th rowspan="2" style="width:28px;">Sr.<br/>No.</th>
          <th rowspan="2" style="text-align:left;padding-left:6px;">Name of Product / Service</th>
          <th rowspan="2" style="width:62px;">HSN / SAC</th>
          <th rowspan="2" style="width:64px;">Qty</th>
          <th rowspan="2" style="width:48px;">Rate</th>
          <th rowspan="2" style="width:68px;">Taxable Value</th>
          ${isIntra ? '<th colspan="2">CGST</th><th colspan="2">SGST</th>' : '<th colspan="2">IGST</th>'}
          <th rowspan="2" style="width:68px;">Total</th>
        </tr>
        <tr>
          ${isIntra ? '<th style="width:36px;">%</th><th style="width:54px;">Amount</th><th style="width:36px;">%</th><th style="width:54px;">Amount</th>' : '<th style="width:42px;">%</th><th style="width:68px;">Amount</th>'}
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        ${fillerRows}
        <tr class="tot-row">
          <td colspan="3" style="text-align:center;">Total</td>
          <td style="text-align:right;">${totalQty.toFixed(2)} ${escapeHtml(firstUnit)}</td>
          <td></td>
          <td style="text-align:right;">${fmtMoney(invoice.taxableValue)}</td>
          ${
            isIntra
              ? `<td></td><td style="text-align:right;">${fmtMoney(invoice.cgstTotal)}</td><td></td><td style="text-align:right;">${fmtMoney(invoice.sgstTotal)}</td>`
              : `<td></td><td style="text-align:right;">${fmtMoney(invoice.igstTotal)}</td>`
          }
          <td style="text-align:right;">${fmtMoney(invoice.finalAmount)}</td>
        </tr>
      </tbody>
    </table>

    <div class="bottom-grid">
      <div class="b-left">
        <div class="sub-head">Total in words</div>
        <div class="words-box">${escapeHtml(words)}</div>
        <div class="sub-head">Terms and Conditions</div>
        <div class="terms-box">${escapeHtml(settings.termsAndConditions || 'Subject to local Jurisdiction.\nGoods once sold will not be taken back.')}</div>
      </div>
      <div class="b-right">
        <div class="sum-line sum-bold"><span>Taxable Amount</span><span>${fmtMoney(invoice.taxableValue)}</span></div>
        ${
          isIntra
            ? `<div class="sum-line"><span>Add : CGST</span><span>${fmtMoney(invoice.cgstTotal)}</span></div>
               <div class="sum-line"><span>Add : SGST</span><span>${fmtMoney(invoice.sgstTotal)}</span></div>`
            : `<div class="sum-line"><span>Add : IGST</span><span>${fmtMoney(invoice.igstTotal)}</span></div>`
        }
        <div class="sum-line sum-bold"><span>Total Tax</span><span>${fmtMoney(invoice.totalTax)}</span></div>
        ${invoice.roundOff !== 0 ? `<div class="sum-line"><span>Round Off</span><span>${invoice.roundOff.toFixed(2)}</span></div>` : ''}
        <div class="sum-line sum-bold" style="font-size:11.5px;"><span>Total Amount After Tax</span><span>&#8377;${fmtMoney(invoice.finalAmount)}</span></div>
        <div class="sum-line" style="justify-content:flex-end;font-size:9px;font-weight:700;">(E &amp; O.E.)</div>
        <div class="sig-area">
          <div>
            <div style="font-size:8.5px;">Certified that the particulars given above are true and correct.</div>
            <div style="font-weight:800;font-size:10.5px;margin-top:4px;">For ${escapeHtml(business.businessName)}</div>
          </div>
          ${sigSrc ? `<img class="sig-img" src="${escapeHtml(sigSrc)}" />` : '<div style="height:30px;"></div>'}
          <div style="font-size:9.5px;border-top:1px solid #0F4C81;padding-top:3px;">Authorised Signatory</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export async function buildInvoiceHtml(
  invoice: InvoiceWithItems,
  business: Business,
  settings: BusinessSettings,
  templateOverride?: InvoiceTemplateType
): Promise<string> {
  const template = templateOverride ?? settings.invoiceTemplate ?? 'classic';
  const logoSrc = await toImageDataUri(business.logoUri);
  const sigSrc = await toImageDataUri(business.signatureUri);
  const slabs = buildSlabs(invoice);
  const isIntra = invoice.supplyType === 'intra_state';
  const words = amountInWordsINR(invoice.finalAmount);

  if (template === 'classic') {
    return buildClassicBoxedInvoiceHtml({
      invoice,
      business,
      settings,
      logoSrc,
      sigSrc,
      slabs,
    });
  }

  if (template === 'standard') {
    return buildStandardBlueGstInvoiceHtml({
      invoice,
      business,
      settings,
      logoSrc,
      sigSrc,
    });
  }

  const accentColor =
    template === 'modern' ? '#15803D' : template === 'compact' ? '#1E293B' : '#0F294A';
  const headerBg =
    template === 'modern'
      ? 'linear-gradient(135deg, #0F294A 0%, #1E3A5F 100%)'
      : template === 'compact'
        ? '#F8FAFC'
        : '#0F294A';
  const headerTextColor = template === 'compact' ? '#0F172A' : '#FFFFFF';
  const compactFont = template === 'compact' ? '10px' : '11.5px';

  const itemsHtml = invoice.items
    .map(
      (item, idx) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td>
          <strong>${escapeHtml(item.productName)}</strong>
          ${item.taxMode === 'inclusive' ? '<br/><span style="font-size:9px;color:#64748B;">(Tax Inclusive)</span>' : ''}
        </td>
        <td style="text-align:center;">${escapeHtml(item.hsnSacCode || '-')}</td>
        <td style="text-align:right;">${item.quantity} ${escapeHtml(item.unit)}</td>
        <td style="text-align:right;">&#8377;${fmtMoney(item.unitPrice)}</td>
        <td style="text-align:right;">${item.discount > 0 ? (item.discountType === 'percent' ? `${item.discount}%` : `&#8377;${fmtMoney(item.discount)}`) : '-'}</td>
        <td style="text-align:right;">&#8377;${fmtMoney(item.taxableValue)}</td>
        <td style="text-align:center;">${item.gstRate}%</td>
        ${
          isIntra
            ? `<td style="text-align:right;">&#8377;${fmtMoney(item.cgstAmount)}<br/><span style="font-size:9px;color:#64748B;">(${item.cgstRate}%)</span></td>
               <td style="text-align:right;">&#8377;${fmtMoney(item.sgstAmount)}<br/><span style="font-size:9px;color:#64748B;">(${item.sgstRate}%)</span></td>`
            : `<td style="text-align:right;">&#8377;${fmtMoney(item.igstAmount)}<br/><span style="font-size:9px;color:#64748B;">(${item.igstRate}%)</span></td>`
        }
        <td style="text-align:right;font-weight:600;">&#8377;${fmtMoney(item.lineTotal)}</td>
      </tr>`
    )
    .join('');

  const slabHtml = slabs
    .map(
      (s) => `
      <tr>
        <td>${s.gstRate}%</td>
        <td style="text-align:right;">&#8377;${fmtMoney(s.taxableValue)}</td>
        ${
          isIntra
            ? `<td style="text-align:right;">${s.cgstRate}%</td>
               <td style="text-align:right;">&#8377;${fmtMoney(s.cgstAmount)}</td>
               <td style="text-align:right;">${s.sgstRate}%</td>
               <td style="text-align:right;">&#8377;${fmtMoney(s.sgstAmount)}</td>`
            : `<td style="text-align:right;">${s.igstRate}%</td>
               <td style="text-align:right;">&#8377;${fmtMoney(s.igstAmount)}</td>`
        }
        <td style="text-align:right;font-weight:600;">&#8377;${fmtMoney(s.totalTax)}</td>
      </tr>`
    )
    .join('');

  const hasBankDetails =
    Boolean(settings.bankName) ||
    Boolean(settings.accountNumber) ||
    Boolean(settings.ifscCode) ||
    Boolean(settings.upiId);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    margin: 0 auto;
    padding: 10px;
    width: 100%;
    max-width: 190mm;
    color: #0F172A;
    font-size: ${compactFont};
    background: #FFFFFF;
  }
  @media print {
    body { padding: 0; max-width: 100%; }
    .summary-row, .footer { page-break-inside: avoid; }
  }
  .page {
    border: 1.5px solid #CBD5E1;
    border-radius: 6px;
    overflow: hidden;
    position: relative;
  }
  .watermark {
    position: fixed;
    top: 42%;
    left: 20%;
    font-size: 64px;
    font-weight: 800;
    color: rgba(185, 28, 28, 0.14);
    transform: rotate(-28deg);
    pointer-events: none;
    z-index: 10;
    border: 4px solid rgba(185, 28, 28, 0.14);
    padding: 8px 24px;
  }
  .header {
    background: ${headerBg};
    color: ${headerTextColor};
    padding: 16px 18px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 3px solid ${accentColor};
  }
  .brand-left {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .logo {
    width: 56px;
    height: 56px;
    object-fit: contain;
    background: #FFFFFF;
    border-radius: 6px;
    padding: 4px;
  }
  .biz-name {
    font-size: 18px;
    font-weight: 700;
    margin: 0 0 3px 0;
  }
  .biz-meta {
    font-size: 10.5px;
    opacity: 0.92;
    line-height: 1.4;
  }
  .doc-title {
    text-align: right;
  }
  .doc-title h2 {
    margin: 0 0 4px 0;
    font-size: 16px;
    letter-spacing: 0.6px;
    text-transform: uppercase;
  }
  .status-pill {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    background: ${invoice.isCancelled ? '#FEE2E2' : invoice.paymentStatus === 'paid' ? '#DCFCE7' : '#FEF3C7'};
    color: ${invoice.isCancelled ? '#B91C1C' : invoice.paymentStatus === 'paid' ? '#15803D' : '#B45309'};
  }
  .grid-2 {
    display: flex;
    border-bottom: 1px solid #CBD5E1;
  }
  .col {
    flex: 1;
    padding: 12px 16px;
  }
  .col + .col {
    border-left: 1px solid #CBD5E1;
  }
  .section-label {
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    color: #475569;
    margin-bottom: 5px;
    letter-spacing: 0.5px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th {
    background: #F1F5F9;
    color: #0F294A;
    font-weight: 700;
    font-size: 10px;
    text-transform: uppercase;
    padding: 7px 6px;
    border-bottom: 1.5px solid #CBD5E1;
    border-right: 1px solid #E2E8F0;
  }
  td {
    padding: 7px 6px;
    border-bottom: 1px solid #E2E8F0;
    border-right: 1px solid #E2E8F0;
    vertical-align: top;
  }
  th:last-child, td:last-child { border-right: none; }
  .summary-row {
    display: flex;
    border-top: 1px solid #CBD5E1;
  }
  .words-box {
    flex: 1.3;
    padding: 12px 16px;
    border-right: 1px solid #CBD5E1;
  }
  .totals-box {
    flex: 1;
    padding: 10px 16px;
  }
  .tot-line {
    display: flex;
    justify-content: space-between;
    padding: 3px 0;
  }
  .tot-grand {
    display: flex;
    justify-content: space-between;
    padding: 7px 0;
    margin-top: 5px;
    border-top: 1.5px solid #0F294A;
    border-bottom: 1.5px solid #0F294A;
    font-size: 13.5px;
    font-weight: 800;
    color: #0F294A;
  }
  .footer {
    display: flex;
    border-top: 1px solid #CBD5E1;
  }
  .terms-box {
    flex: 1.4;
    padding: 12px 16px;
    border-right: 1px solid #CBD5E1;
    font-size: 10px;
    color: #334155;
    white-space: pre-line;
  }
  .sig-box {
    flex: 1;
    padding: 12px 16px;
    text-align: right;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 92px;
  }
  .sig-img {
    max-height: 46px;
    max-width: 150px;
    object-fit: contain;
    align-self: flex-end;
  }
</style>
</head>
<body>
  ${invoice.isCancelled ? '<div class="watermark">CANCELLED</div>' : ''}
  <div class="page">
    <div class="header">
      <div class="brand-left">
        ${logoSrc ? `<img class="logo" src="${escapeHtml(logoSrc)}" />` : ''}
        <div>
          <div class="biz-name">${escapeHtml(business.businessName)}</div>
          <div class="biz-meta">
            ${escapeHtml(business.address)}<br/>
            State: ${escapeHtml(business.state)} (${escapeHtml(business.stateCode)}) &bull; Ph: ${escapeHtml(business.phone)}
            ${business.email ? ` &bull; ${escapeHtml(business.email)}` : ''}<br/>
            <strong>GSTIN: ${escapeHtml(business.gstin || 'Unregistered')}</strong>
          </div>
        </div>
      </div>
      <div class="doc-title">
        <h2>Tax Invoice</h2>
        ${invoice.isCancelled ? '<div class="status-pill">CANCELLED</div>' : ''}
      </div>
    </div>

    <div class="grid-2">
      <div class="col">
        <div class="section-label">Billed To</div>
        <div style="font-size:13px;font-weight:700;margin-bottom:3px;">${escapeHtml(invoice.customerName)}</div>
        <div style="line-height:1.45;color:#334155;">
          ${invoice.customerAddress ? `${escapeHtml(invoice.customerAddress)}<br/>` : ''}
          ${invoice.customerPhone ? `Phone: ${escapeHtml(invoice.customerPhone)}<br/>` : ''}
          ${invoice.customerGstin ? `<strong>GSTIN: ${escapeHtml(invoice.customerGstin)}</strong><br/>` : ''}
          Place of Supply: ${escapeHtml(invoice.placeOfSupply)} (${escapeHtml(invoice.placeOfSupplyCode)})
        </div>
      </div>
      <div class="col">
        <div class="section-label">Invoice Details</div>
        <table style="border:none;">
          <tr><td style="border:none;padding:2px 0;color:#475569;">Invoice No:</td><td style="border:none;padding:2px 0;text-align:right;font-weight:700;">${escapeHtml(invoice.invoiceNumber)}</td></tr>
          <tr><td style="border:none;padding:2px 0;color:#475569;">Invoice Date:</td><td style="border:none;padding:2px 0;text-align:right;">${formatDisplayDate(invoice.invoiceDate)}</td></tr>
          <tr><td style="border:none;padding:2px 0;color:#475569;">Supply Type:</td><td style="border:none;padding:2px 0;text-align:right;">${isIntra ? 'Intra-State (CGST+SGST)' : 'Inter-State (IGST)'}</td></tr>
          ${invoice.deliveryMode ? `<tr><td style="border:none;padding:2px 0;color:#475569;">Delivery Mode:</td><td style="border:none;padding:2px 0;text-align:right;">${escapeHtml(invoice.deliveryMode)}</td></tr>` : ''}
          ${invoice.vehicleNumber ? `<tr><td style="border:none;padding:2px 0;color:#475569;">Vehicle No:</td><td style="border:none;padding:2px 0;text-align:right;font-weight:600;">${escapeHtml(invoice.vehicleNumber)}</td></tr>` : ''}
          ${invoice.ewayBillNumber ? `<tr><td style="border:none;padding:2px 0;color:#475569;">E-Way Bill No:</td><td style="border:none;padding:2px 0;text-align:right;font-weight:600;">${escapeHtml(invoice.ewayBillNumber)}</td></tr>` : ''}
        </table>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:28px;">#</th>
          <th style="text-align:left;">Item Description</th>
          <th>HSN/SAC</th>
          <th style="text-align:right;">Qty</th>
          <th style="text-align:right;">Rate</th>
          <th style="text-align:right;">Disc</th>
          <th style="text-align:right;">Taxable</th>
          <th>GST</th>
          ${isIntra ? '<th style="text-align:right;">CGST</th><th style="text-align:right;">SGST</th>' : '<th style="text-align:right;">IGST</th>'}
          <th style="text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div class="summary-row">
      <div class="words-box">
        <div class="section-label">Amount in Words</div>
        <div style="font-weight:600;color:#0F172A;margin-bottom:10px;">${escapeHtml(words)}</div>

        <div class="section-label" style="margin-top:8px;">Tax Summary</div>
        <table style="border:1px solid #E2E8F0;">
          <thead>
            <tr>
              <th style="text-align:left;">Slab</th>
              <th style="text-align:right;">Taxable</th>
              ${isIntra ? '<th style="text-align:right;">CGST %</th><th style="text-align:right;">CGST</th><th style="text-align:right;">SGST %</th><th style="text-align:right;">SGST</th>' : '<th style="text-align:right;">IGST %</th><th style="text-align:right;">IGST</th>'}
              <th style="text-align:right;">Total Tax</th>
            </tr>
          </thead>
          <tbody>
            ${slabHtml}
          </tbody>
        </table>

        ${
          hasBankDetails
            ? `<div style="margin-top:10px;">
                <div class="section-label">Bank & Payment Details</div>
                <div style="font-size:10px;line-height:1.45;color:#334155;">
                  ${settings.bankName ? `Bank: ${escapeHtml(settings.bankName)}<br/>` : ''}
                  ${settings.accountNumber ? `A/C No: ${escapeHtml(settings.accountNumber)}<br/>` : ''}
                  ${settings.ifscCode ? `IFSC: ${escapeHtml(settings.ifscCode)}<br/>` : ''}
                  ${settings.upiId ? `UPI ID: ${escapeHtml(settings.upiId)}` : ''}
                </div>
              </div>`
            : ''
        }
      </div>

      <div class="totals-box">
        <div class="tot-line"><span>Subtotal</span><span>&#8377;${fmtMoney(invoice.subtotal)}</span></div>
        ${invoice.totalDiscount > 0 ? `<div class="tot-line"><span>Discount</span><span>-&#8377;${fmtMoney(invoice.totalDiscount)}</span></div>` : ''}
        <div class="tot-line"><span>Taxable Value</span><span>&#8377;${fmtMoney(invoice.taxableValue)}</span></div>
        ${
          isIntra
            ? `<div class="tot-line"><span>CGST</span><span>&#8377;${fmtMoney(invoice.cgstTotal)}</span></div>
               <div class="tot-line"><span>SGST</span><span>&#8377;${fmtMoney(invoice.sgstTotal)}</span></div>`
            : `<div class="tot-line"><span>IGST</span><span>&#8377;${fmtMoney(invoice.igstTotal)}</span></div>`
        }
        <div class="tot-line"><span>Grand Total</span><span>&#8377;${fmtMoney(invoice.grandTotal)}</span></div>
        ${invoice.roundOff !== 0 ? `<div class="tot-line"><span>Round Off</span><span>${invoice.roundOff > 0 ? '+' : ''}&#8377;${fmtMoney(invoice.roundOff)}</span></div>` : ''}
        <div class="tot-grand"><span>Payable Amount</span><span>&#8377;${fmtMoney(invoice.finalAmount)}</span></div>
        ${invoice.notes ? `<div style="margin-top:8px;font-size:10px;color:#475569;"><strong>Notes:</strong> ${escapeHtml(invoice.notes)}</div>` : ''}
      </div>
    </div>

    <div class="footer">
      <div class="terms-box">
        <div class="section-label">Terms & Conditions</div>
        ${escapeHtml(settings.termsAndConditions || 'Subject to local jurisdiction.')}
        ${settings.defaultPaymentTerms ? `\nPayment Terms: ${escapeHtml(settings.defaultPaymentTerms)}` : ''}
      </div>
      <div class="sig-box">
        <div style="font-size:10px;color:#475569;">For <strong>${escapeHtml(business.businessName)}</strong></div>
        ${sigSrc ? `<img class="sig-img" src="${escapeHtml(sigSrc)}" />` : '<div style="height:32px;"></div>'}
        <div style="font-size:10px;font-weight:700;border-top:1px solid #94A3B8;padding-top:4px;">Authorized Signatory</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export async function generateInvoicePdfFile(
  invoice: InvoiceWithItems,
  business: Business,
  settings: BusinessSettings,
  templateOverride?: InvoiceTemplateType
): Promise<string> {
  const html = await buildInvoiceHtml(invoice, business, settings, templateOverride);
  // A4 portrait dimensions in points (595 x 842)
  const { uri } = await Print.printToFileAsync({
    html,
    width: 595,
    height: 842,
  });

  const safeName = invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (FileSystem.documentDirectory) {
    const destUri = `${FileSystem.documentDirectory}${safeName}.pdf`;
    try {
      await FileSystem.copyAsync({ from: uri, to: destUri });
      return destUri;
    } catch {
      return uri;
    }
  }
  return uri;
}

export async function printInvoicePdf(
  invoice: InvoiceWithItems,
  business: Business,
  settings: BusinessSettings,
  templateOverride?: InvoiceTemplateType
): Promise<void> {
  const html = await buildInvoiceHtml(invoice, business, settings, templateOverride);
  await Print.printAsync({ html });
}

export async function shareInvoicePdf(pdfUri: string, invoiceNumber: string): Promise<void> {
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('File sharing is not available on this device.');
  }
  await Sharing.shareAsync(pdfUri, {
    mimeType: 'application/pdf',
    dialogTitle: `Share Invoice ${invoiceNumber}`,
    UTI: 'com.adobe.pdf',
  });
}

export async function shareInvoiceViaWhatsApp(
  invoice: InvoiceWithItems,
  business: Business,
  pdfUri: string
): Promise<void> {
  const summary =
    `*${business.businessName}* - GST Invoice\n` +
    `Invoice No: ${invoice.invoiceNumber}\n` +
    `Date: ${formatDisplayDate(invoice.invoiceDate)}\n` +
    `Total Amount: Rs. ${fmtMoney(invoice.finalAmount)}\n` +
    `Paid: Rs. ${fmtMoney(invoice.amountPaid)}\n` +
    `Balance Due: Rs. ${fmtMoney(invoice.balanceDue)}\n` +
    `Thank you for your business!`;

  const phoneDigits = (invoice.customerPhone || '').replace(/\D/g, '');
  if (phoneDigits.length === 10 && Platform.OS !== 'web') {
    const waUrl = `whatsapp://send?phone=91${phoneDigits}&text=${encodeURIComponent(summary)}`;
    const canOpen = await Linking.canOpenURL(waUrl);
    if (canOpen) {
      // Share PDF directly via native sheet if preferred, or open WhatsApp chat with summary
      await Sharing.shareAsync(pdfUri, {
        mimeType: 'application/pdf',
        dialogTitle: `Send ${invoice.invoiceNumber} to WhatsApp`,
        UTI: 'com.adobe.pdf',
      });
      return;
    }
  }

  await shareInvoicePdf(pdfUri, invoice.invoiceNumber);
}

export async function shareInvoiceViaEmail(
  invoice: InvoiceWithItems,
  business: Business,
  pdfUri: string
): Promise<void> {
  const available = await Sharing.isAvailableAsync();
  if (available) {
    await Sharing.shareAsync(pdfUri, {
      mimeType: 'application/pdf',
      dialogTitle: `Email Invoice ${invoice.invoiceNumber}`,
      UTI: 'com.adobe.pdf',
    });
    return;
  }

  const subject = `GST Invoice ${invoice.invoiceNumber} from ${business.businessName}`;
  const body = `Dear ${invoice.customerName},\n\nPlease find details for Invoice ${invoice.invoiceNumber} dated ${formatDisplayDate(invoice.invoiceDate)} for Rs. ${fmtMoney(invoice.finalAmount)}.\n\nRegards,\n${business.businessName}`;
  await Linking.openURL(
    `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  );
}

export async function generateAndShareKhataPdf(params: {
  business: Business;
  partyName: string;
  partyPhone: string;
  partyAddress?: string;
  entries: {
    entryDate: string;
    entryType: 'gave' | 'got';
    productName?: string;
    quantity?: number;
    unit?: string;
    rate?: number;
    amount: number;
    paymentMode: string;
    notes: string;
  }[];
  totalGave: number;
  totalGot: number;
  netBalance: number;
  printDirectly?: boolean;
}): Promise<void> {
  const {
    business,
    partyName,
    partyPhone,
    partyAddress,
    entries,
    totalGave,
    totalGot,
    netBalance,
    printDirectly,
  } = params;

  let running = 0;
  const rowsHtml = entries
    .map((e) => {
      running =
        e.entryType === 'gave'
          ? round2(running + e.amount)
          : round2(running - e.amount);
      const itemLabel = e.productName
        ? `<strong>${escapeHtml(e.productName)}</strong> (${e.quantity ?? 1} ${escapeHtml(e.unit || 'PCS')} &times; &#8377;${fmtMoney(e.rate ?? 0)})`
        : e.entryType === 'got'
          ? `Payment Received (${escapeHtml(e.paymentMode)})`
          : 'Khata Entry';

      return `
      <tr>
        <td>${formatDisplayDate(e.entryDate)}</td>
        <td>${itemLabel}${e.notes ? `<br/><span style="color:#64748B;font-size:9.5px;">${escapeHtml(e.notes)}</span>` : ''}</td>
        <td style="text-align:right;color:#B91C1C;font-weight:600;">${e.entryType === 'gave' ? `&#8377;${fmtMoney(e.amount)}` : '-'}</td>
        <td style="text-align:right;color:#15803D;font-weight:600;">${e.entryType === 'got' ? `&#8377;${fmtMoney(e.amount)}` : '-'}</td>
        <td style="text-align:right;font-weight:700;">&#8377;${fmtMoney(Math.abs(running))} ${running >= 0 ? 'Dr' : 'Cr'}</td>
      </tr>`;
    })
    .join('');

  const netLabel =
    netBalance > 0
      ? `Total Balance Due: &#8377;${fmtMoney(netBalance)}`
      : netBalance < 0
        ? `Advance Balance: &#8377;${fmtMoney(Math.abs(netBalance))}`
        : 'Account Settled (&#8377;0.00)';

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: Arial, sans-serif; padding: 12px; margin: 0 auto; max-width: 190mm; color: #0F172A; font-size: 11px; }
  @media print { body { padding: 0; max-width: 100%; } }
  .header { background: #0F294A; color: #FFFFFF; padding: 14px 16px; border-radius: 6px; margin-bottom: 14px; }
  .summary { display: flex; gap: 12px; margin-bottom: 14px; }
  .box { flex: 1; border: 1px solid #CBD5E1; border-radius: 6px; padding: 10px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #F1F5F9; color: #0F294A; padding: 7px; border: 1px solid #CBD5E1; text-align: left; }
  td { padding: 7px; border: 1px solid #E2E8F0; vertical-align: top; }
</style>
</head>
<body>
  <div class="header">
    <div style="font-size:17px;font-weight:800;">${escapeHtml(business.businessName)} - Khata Book Page</div>
    <div style="font-size:11.5px;margin-top:4px;">Customer: <strong>${escapeHtml(partyName)}</strong> ${partyPhone ? `| Ph: ${escapeHtml(partyPhone)}` : ''}</div>
    ${partyAddress ? `<div style="font-size:10.5px;opacity:0.9;margin-top:2px;">Address: ${escapeHtml(partyAddress)}</div>` : ''}
  </div>
  <div class="summary">
    <div class="box"><div style="color:#64748B;font-size:10px;">TOTAL PURCHASED</div><div style="color:#B91C1C;font-size:15px;font-weight:800;">&#8377;${fmtMoney(totalGave)}</div></div>
    <div class="box"><div style="color:#64748B;font-size:10px;">TOTAL PAID</div><div style="color:#15803D;font-size:15px;font-weight:800;">&#8377;${fmtMoney(totalGot)}</div></div>
    <div class="box"><div style="color:#64748B;font-size:10px;">NET TOTAL</div><div style="color:#0F294A;font-size:14px;font-weight:800;">${netLabel}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Product / Particulars</th>
        <th style="text-align:right;">Purchased (+)</th>
        <th style="text-align:right;">Paid (-)</th>
        <th style="text-align:right;">Running Total</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

  if (printDirectly) {
    await Print.printAsync({ html });
    return;
  }

  const { uri } = await Print.printToFileAsync({
    html,
    width: 595,
    height: 842,
  });
  const safeName = partyName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const dest = `${FileSystem.documentDirectory}Khata_${safeName}.pdf`;
  await FileSystem.copyAsync({ from: uri, to: dest });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(dest, {
      mimeType: 'application/pdf',
      dialogTitle: `Khata Book - ${partyName}`,
      UTI: 'com.adobe.pdf',
    });
  }
}
