import AsyncStorage from '@react-native-async-storage/async-storage';
import { findStateByCode } from '../constants/indianStates';
import { getDatabase } from '../db/database';
import { normalizeGSTIN, validateGSTIN } from '../utils/validators';
import { getMigratedSecureSecret } from './secureSession';

export const GSTIN_API_KEY_STORAGE = 'smartgst_gstin_api_key';
export const GSTIN_PROVIDER_STORAGE = 'smartgst_gstin_provider';

export type GstinApiProvider = 'gstinapi' | 'gstincheck' | 'custom';

export interface GstinDetailsResult {
  gstin: string;
  pan: string;
  stateCode: string;
  stateName: string;
  companyName?: string;
  tradeName?: string;
  address?: string;
  phone?: string;
  status?: string;
  source: 'api' | 'local_cache' | 'parsed_only';
  message: string;
}

export function extractPanFromGstin(gstin: string): string {
  const clean = normalizeGSTIN(gstin);
  if (clean.length >= 12) {
    return clean.slice(2, 12);
  }
  return '';
}

function parseTaxpayerJson(
  json: any,
  gstin: string,
  pan: string,
  stateCode: string,
  stateName: string
): GstinDetailsResult | null {
  const data = json?.data || json?.taxpayerInfo || json;
  if (!data || typeof data !== 'object') return null;

  const companyName =
    data.trade_name ||
    data.tradeNam ||
    data.legal_name ||
    data.lgnm ||
    data.tradeName ||
    data.legalName ||
    data.companyName;

  let formattedAddr = '';
  const pradr = data.pradr?.addr || data.pradr;
  if (typeof data.address === 'string' && data.address.trim()) {
    formattedAddr = data.address.trim();
    if (data.pincode && !formattedAddr.includes(String(data.pincode))) {
      formattedAddr = `${formattedAddr} - ${data.pincode}`;
    }
  } else if (typeof pradr === 'string' && pradr.trim()) {
    formattedAddr = pradr.trim();
  } else if (pradr && typeof pradr === 'object') {
    formattedAddr = [
      pradr.bno,
      pradr.flno,
      pradr.bnm,
      pradr.st,
      pradr.loc,
      pradr.dst || pradr.city,
      pradr.stcd,
      pradr.pncd,
    ]
      .filter(Boolean)
      .join(', ');
  } else if (typeof data.adr === 'string' && data.adr.trim()) {
    formattedAddr = data.adr.trim();
  }

  if (!companyName) return null;

  return {
    gstin,
    pan,
    stateCode,
    stateName,
    companyName: String(companyName).trim(),
    tradeName:
      data.trade_name || data.tradeNam
        ? String(data.trade_name || data.tradeNam).trim()
        : undefined,
    address: formattedAddr,
    status: data.sts || data.status,
    source: 'api',
    message: `Auto-filled "${String(companyName).trim()}" from GSTIN registry.`,
  };
}

export async function lookupGstinDetails(
  rawGstin: string,
  businessId?: string
): Promise<GstinDetailsResult> {
  const gstin = normalizeGSTIN(rawGstin);
  const check = validateGSTIN(gstin, true);
  if (!check.valid || !check.stateCode) {
    throw new Error(check.error || 'Invalid GSTIN');
  }

  const stateObj = findStateByCode(check.stateCode);
  const stateCode = check.stateCode;
  const stateName = stateObj?.name || '';
  const pan = extractPanFromGstin(gstin);

  // 1. Check local SQLite saved customers and past invoices first (works 100% offline)
  try {
    const db = await getDatabase();
    if (businessId) {
      const cust = await db.getFirstAsync<{
        name: string;
        billing_address: string;
        phone: string;
        state: string;
        state_code: string;
      }>(
        `SELECT name, billing_address, phone, state, state_code
         FROM customers
         WHERE business_id = ? AND deleted_at IS NULL AND UPPER(gstin) = ?
         LIMIT 1`,
        [businessId, gstin]
      );
      if (cust) {
        return {
          gstin,
          pan,
          stateCode: cust.state_code || stateCode,
          stateName: cust.state || stateName,
          companyName: cust.name,
          address: cust.billing_address,
          phone: cust.phone,
          source: 'local_cache',
          message: `Auto-filled "${cust.name}" from saved customers.`,
        };
      }

      const prevInv = await db.getFirstAsync<{
        customer_name: string;
        customer_address: string;
        customer_phone: string;
        place_of_supply: string;
        place_of_supply_code: string;
      }>(
        `SELECT customer_name, customer_address, customer_phone, place_of_supply, place_of_supply_code
         FROM invoices
         WHERE business_id = ? AND UPPER(customer_gstin) = ?
         ORDER BY created_at DESC
         LIMIT 1`,
        [businessId, gstin]
      );
      if (prevInv) {
        return {
          gstin,
          pan,
          stateCode: prevInv.place_of_supply_code || stateCode,
          stateName: prevInv.place_of_supply || stateName,
          companyName: prevInv.customer_name,
          address: prevInv.customer_address,
          phone: prevInv.customer_phone,
          source: 'local_cache',
          message: `Auto-filled "${prevInv.customer_name}" from previous invoice.`,
        };
      }
    }
  } catch {
    // Continue to API lookup
  }

  // 2. Live API lookup using user-configured key stored in encrypted SecureStore
  const storedKey = (await getMigratedSecureSecret(GSTIN_API_KEY_STORAGE)).trim();
  const storedProvider =
    ((await AsyncStorage.getItem(GSTIN_PROVIDER_STORAGE)) as GstinApiProvider | null) ||
    'gstinapi';

  const apiKey = storedKey;
  const customUrl = (process.env.EXPO_PUBLIC_GSTIN_API_URL || '').trim();
  const safeCustomUrl = customUrl.startsWith('https://') ? customUrl : '';

  if (apiKey || safeCustomUrl) {
    try {
      if (safeCustomUrl) {
        const url = safeCustomUrl
          .replace('{gstin}', encodeURIComponent(gstin))
          .replace('{key}', encodeURIComponent(apiKey));
        const res = await fetch(url, {
          headers: {
            Accept: 'application/json',
            ...(apiKey ? { 'x-api-key': apiKey } : {}),
          },
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.success !== false) {
            const parsed = parseTaxpayerJson(json, gstin, pan, stateCode, stateName);
            if (parsed) return parsed;
          }
        }
      } else if (storedProvider === 'gstinapi' || apiKey.startsWith('gak_')) {
        const res = await fetch(
          `https://www.gstinapi.in/v1/gstin/${encodeURIComponent(gstin)}`,
          {
            headers: {
              Accept: 'application/json',
              'x-api-key': apiKey,
            },
          }
        );
        if (res.ok) {
          const json = await res.json();
          if (json?.success !== false) {
            const parsed = parseTaxpayerJson(json, gstin, pan, stateCode, stateName);
            if (parsed) return parsed;
          }
        }
      } else {
        const res = await fetch(
          `https://sheet.gstincheck.co.in/check/${encodeURIComponent(apiKey)}/${encodeURIComponent(gstin)}`,
          { headers: { Accept: 'application/json' } }
        );
        if (res.ok) {
          const json = await res.json();
          if (json?.success !== false && json?.flag !== false) {
            const parsed = parseTaxpayerJson(json, gstin, pan, stateCode, stateName);
            if (parsed) return parsed;
          }
        }
      }
    } catch {
      // Silently fall back to manual entry when offline or credits exhausted
    }
  }

  return {
    gstin,
    pan,
    stateCode,
    stateName,
    source: 'parsed_only',
    message: `State ${stateName} (${stateCode}) & PAN ${pan} filled. Enter company name and address manually.`,
  };
}

export const GST_PORTAL_SEARCH_URL =
  'https://services.gst.gov.in/services/searchtp';
