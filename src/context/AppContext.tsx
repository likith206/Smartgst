import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Business,
  BusinessSettings,
  GstSettings,
  UserProfile,
} from '../types/models';
import { getUserById } from '../db/repositories/authRepository';
import {
  getBusinessesByUser,
  getBusinessSettings,
  getGstSettings,
  setDefaultBusiness,
} from '../db/repositories/businessRepository';
import {
  checkCloudSessionActive,
  getPendingSyncCount,
  pullCloudDataForUser,
  syncPendingData,
  SyncResult,
  syncWorkspaceStep,
} from '../services/syncService';
import { getDatabase } from '../db/database';
import {
  getSupabaseClient,
  isSupabaseConfigured,
} from '../services/supabaseClient';
import {
  loadSessionUserId,
  saveSessionUserId,
} from '../services/secureSession';

const ACTIVE_BIZ_KEY = 'smartgst_active_business_id';
const FOREGROUND_SYNC_THROTTLE_MS = 12_000;

interface AppContextValue {
  isBootstrapping: boolean;
  isCloudSyncEnabled: boolean;
  cloudSessionMissing: boolean;
  user: UserProfile | null;
  businesses: Business[];
  activeBusiness: Business | null;
  businessSettings: BusinessSettings | null;
  gstSettings: GstSettings | null;
  isOnline: boolean;
  pendingSyncCount: number;
  lastSyncResult: SyncResult | null;
  dataRevision: number;
  notifyDataChanged: () => void;
  setSessionUser: (user: UserProfile, preferredBusinessId?: string) => Promise<void>;
  refreshBusinessData: () => Promise<void>;
  switchBusiness: (businessId: string) => Promise<void>;
  triggerSync: () => Promise<SyncResult | null>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue>({
  isBootstrapping: true,
  isCloudSyncEnabled: false,
  cloudSessionMissing: false,
  user: null,
  businesses: [],
  activeBusiness: null,
  businessSettings: null,
  gstSettings: null,
  isOnline: true,
  pendingSyncCount: 0,
  lastSyncResult: null,
  dataRevision: 0,
  notifyDataChanged: () => {},
  setSessionUser: async () => {},
  refreshBusinessData: async () => {},
  switchBusiness: async () => {},
  triggerSync: async () => null,
  logout: async () => {},
});

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [activeBusiness, setActiveBusiness] = useState<Business | null>(null);
  const [businessSettings, setBusinessSettings] =
    useState<BusinessSettings | null>(null);
  const [gstSettings, setGstSettings] = useState<GstSettings | null>(null);
  const initialOnline =
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true;
  const [isOnline, setIsOnline] = useState(initialOnline);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [lastSyncResult, setLastSyncResult] = useState<SyncResult | null>(null);
  const [cloudSessionMissing, setCloudSessionMissing] = useState(false);
  const [dataRevision, setDataRevision] = useState(0);

  const wasOfflineRef = useRef(!initialOnline);
  const autoSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastForegroundSyncAtRef = useRef<number>(0);

  const isCloudSyncEnabled = isSupabaseConfigured();

  const refreshCloudSessionStatus = useCallback(async (userId: string) => {
    if (!isSupabaseConfigured()) {
      setCloudSessionMissing(false);
      return;
    }
    const active = await checkCloudSessionActive(userId);
    setCloudSessionMissing(!active);
  }, []);

  const loadUserWorkspace = useCallback(
    async (userId: string, preferredBizId?: string) => {
      const profile = await getUserById(userId);
      if (!profile) {
        await saveSessionUserId(null);
        setUser(null);
        setBusinesses([]);
        setActiveBusiness(null);
        setCloudSessionMissing(false);
        return null;
      }

      setUser(profile);
      const [bizList] = await Promise.all([
        getBusinessesByUser(userId),
        refreshCloudSessionStatus(userId),
      ]);
      setBusinesses(bizList);

      const savedBizId =
        preferredBizId || (await AsyncStorage.getItem(ACTIVE_BIZ_KEY));
      const selected =
        bizList.find((b) => b.id === savedBizId) ||
        bizList.find((b) => b.isDefault) ||
        bizList[0] ||
        null;

      setActiveBusiness(selected);
      if (selected) {
        await AsyncStorage.setItem(ACTIVE_BIZ_KEY, selected.id);
        const [bSettings, gSettings, pending] = await Promise.all([
          getBusinessSettings(selected.id),
          getGstSettings(selected.id),
          getPendingSyncCount(selected.id),
        ]);
        setBusinessSettings(bSettings);
        setGstSettings(gSettings);
        setPendingSyncCount(pending);
      } else {
        setBusinessSettings(null);
        setGstSettings(null);
        setPendingSyncCount(0);
      }
      return selected;
    },
    [refreshCloudSessionStatus]
  );

  const runBidirectionalSync = useCallback(
    async (userId: string, businessId: string | null): Promise<SyncResult> => {
      const outcome = await syncWorkspaceStep(userId, businessId);
      setCloudSessionMissing(outcome.cloudSessionMissing);
      setLastSyncResult(outcome.result);
      setPendingSyncCount(outcome.result.pendingCount);

      if (outcome.shouldReloadWorkspace) {
        await loadUserWorkspace(userId, businessId ?? undefined);
        setDataRevision((v) => v + 1);
      }

      return outcome.result;
    },
    [loadUserWorkspace]
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await getDatabase();
        const storedUserId = await loadSessionUserId();
        if (storedUserId && mounted) {
          const selectedBiz = await loadUserWorkspace(storedUserId);
          const browserOnline =
            typeof navigator === 'undefined' || navigator.onLine !== false;
          if (isSupabaseConfigured() && browserOnline) {
            lastForegroundSyncAtRef.current = Date.now();
            runBidirectionalSync(storedUserId, selectedBiz?.id ?? null).catch(
              () => {}
            );
          }
        }
      } finally {
        if (mounted) setIsBootstrapping(false);
      }
    })();
    return () => {
      mounted = false;
      if (autoSyncTimerRef.current) {
        clearTimeout(autoSyncTimerRef.current);
      }
    };
  }, [loadUserWorkspace, runBidirectionalSync]);

  const triggerSync = useCallback(async (): Promise<SyncResult | null> => {
    if (!user) return null;
    lastForegroundSyncAtRef.current = Date.now();
    return runBidirectionalSync(user.id, activeBusiness?.id ?? null);
  }, [activeBusiness, user, runBidirectionalSync]);

  useEffect(() => {
    const updateOnline = (connected: boolean) => {
      setIsOnline(connected);
      if (connected && wasOfflineRef.current && user) {
        lastForegroundSyncAtRef.current = Date.now();
        runBidirectionalSync(user.id, activeBusiness?.id ?? null).catch(() => {});
      }
      wasOfflineRef.current = !connected;
    };

    if (typeof window === 'undefined') return undefined;
    const onOnline = () => updateOnline(true);
    const onOffline = () => updateOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [activeBusiness, user, runBidirectionalSync]);

  useEffect(() => {
    const maybeForegroundSync = () => {
      if (!user || !isSupabaseConfigured()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (now - lastForegroundSyncAtRef.current < FOREGROUND_SYNC_THROTTLE_MS) {
        return;
      }
      lastForegroundSyncAtRef.current = now;
      runBidirectionalSync(user.id, activeBusiness?.id ?? null).catch(() => {});
    };

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active') maybeForegroundSync();
    };
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        maybeForegroundSync();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', maybeForegroundSync);
    }
    return () => {
      subscription.remove();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', maybeForegroundSync);
      }
    };
  }, [activeBusiness, user, runBidirectionalSync]);

  const notifyDataChanged = useCallback(() => {
    setDataRevision((v) => v + 1);
    if (activeBusiness) {
      getPendingSyncCount(activeBusiness.id).then(setPendingSyncCount);
    }
    if (isOnline && isSupabaseConfigured() && activeBusiness && user) {
      if (autoSyncTimerRef.current) {
        clearTimeout(autoSyncTimerRef.current);
      }
      const bizId = activeBusiness.id;
      const uid = user.id;
      autoSyncTimerRef.current = setTimeout(() => {
        syncPendingData(bizId, uid)
          .then((res) => {
            setLastSyncResult(res);
            setPendingSyncCount(res.pendingCount);
            if (res.status === 'local_only') {
              refreshCloudSessionStatus(uid);
            } else if (res.status === 'synced') {
              setCloudSessionMissing(false);
            }
          })
          .catch(() => {});
      }, 1500);
    }
  }, [activeBusiness, isOnline, user, refreshCloudSessionStatus]);

  const setSessionUser = useCallback(
    async (profile: UserProfile, preferredBusinessId?: string) => {
      await saveSessionUserId(profile.id);
      const selected = await loadUserWorkspace(profile.id, preferredBusinessId);
      setDataRevision((v) => v + 1);

      // Non-blocking background sync of historical customers/products/invoices/khata
      const browserOnline =
        typeof navigator === 'undefined' || navigator.onLine !== false;
      if (isSupabaseConfigured() && browserOnline) {
        (async () => {
          const hasSession = await checkCloudSessionActive(profile.id);
          setCloudSessionMissing(!hasSession);
          if (!hasSession) return;

          lastForegroundSyncAtRef.current = Date.now();
          const pullRes = await pullCloudDataForUser(profile.id);
          if (
            pullRes.status === 'synced' &&
            (pullRes.pulledRecords > 0 || pullRes.pulledBusinesses > 0)
          ) {
            await loadUserWorkspace(
              profile.id,
              selected?.id ?? preferredBusinessId
            );
            setDataRevision((v) => v + 1);
          }
        })().catch(() => {});
      }
    },
    [loadUserWorkspace]
  );

  const refreshBusinessData = useCallback(async () => {
    if (!user) return;
    await loadUserWorkspace(user.id, activeBusiness?.id);
    setDataRevision((v) => v + 1);
  }, [user, activeBusiness?.id, loadUserWorkspace]);

  const switchBusiness = useCallback(
    async (businessId: string) => {
      if (!user) return;
      await setDefaultBusiness(user.id, businessId);
      await AsyncStorage.setItem(ACTIVE_BIZ_KEY, businessId);
      await loadUserWorkspace(user.id, businessId);
      setDataRevision((v) => v + 1);
      if (isOnline && isSupabaseConfigured()) {
        syncPendingData(businessId, user.id)
          .then((res) => {
            setLastSyncResult(res);
            setPendingSyncCount(res.pendingCount);
          })
          .catch(() => {});
      }
    },
    [user, isOnline, loadUserWorkspace]
  );

  const logout = useCallback(async () => {
    if (autoSyncTimerRef.current) {
      clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }
    lastForegroundSyncAtRef.current = 0;
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignore offline signout error
      }
    }
    await saveSessionUserId(null);
    await AsyncStorage.removeItem(ACTIVE_BIZ_KEY);
    setUser(null);
    setBusinesses([]);
    setActiveBusiness(null);
    setBusinessSettings(null);
    setGstSettings(null);
    setPendingSyncCount(0);
    setLastSyncResult(null);
    setCloudSessionMissing(false);
  }, []);

  return (
    <AppContext.Provider
      value={{
        isBootstrapping,
        isCloudSyncEnabled,
        cloudSessionMissing,
        user,
        businesses,
        activeBusiness,
        businessSettings,
        gstSettings,
        isOnline,
        pendingSyncCount,
        lastSyncResult,
        dataRevision,
        notifyDataChanged,
        setSessionUser,
        refreshBusinessData,
        switchBusiness,
        triggerSync,
        logout,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  return useContext(AppContext);
}
