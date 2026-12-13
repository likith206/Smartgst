import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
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
  getPendingSyncCount,
  pullCloudDataForUser,
  syncPendingData,
  SyncResult,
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

interface AppContextValue {
  isBootstrapping: boolean;
  isCloudSyncEnabled: boolean;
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
  const [isOnline, setIsOnline] = useState(true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [lastSyncResult, setLastSyncResult] = useState<SyncResult | null>(null);
  const [dataRevision, setDataRevision] = useState(0);
  const wasOfflineRef = useRef(false);
  const autoSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isCloudSyncEnabled = isSupabaseConfigured();

  const loadUserWorkspace = useCallback(
    async (userId: string, preferredBizId?: string) => {
      const profile = await getUserById(userId);
      if (!profile) {
        await saveSessionUserId(null);
        setUser(null);
        setBusinesses([]);
        setActiveBusiness(null);
        return null;
      }

      setUser(profile);
      const bizList = await getBusinessesByUser(userId);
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
    []
  );

  const runBidirectionalSync = useCallback(
    async (businessId: string, userId: string): Promise<SyncResult> => {
      const pushRes = await syncPendingData(businessId, userId);
      let combinedRes = pushRes;

      if (pushRes.status !== 'offline' && pushRes.status !== 'local_only') {
        const pullRes = await pullCloudDataForUser(userId);
        if (pullRes.status === 'synced' && pullRes.pulledRecords > 0) {
          await loadUserWorkspace(userId, businessId);
          setDataRevision((v) => v + 1);
          combinedRes = {
            ...pushRes,
            pendingCount: await getPendingSyncCount(businessId),
            message:
              pushRes.syncedCount > 0
                ? `${pushRes.message} Pulled ${pullRes.pulledRecords} cloud update(s).`
                : `Pulled ${pullRes.pulledRecords} cloud update(s) across ${pullRes.pulledBusinesses} business(es).`,
          };
        } else if (pullRes.status === 'error' && pushRes.status === 'synced') {
          combinedRes = {
            ...pushRes,
            status: 'error',
            message: `${pushRes.message} (${pullRes.message})`,
          };
        }
      }

      setLastSyncResult(combinedRes);
      setPendingSyncCount(combinedRes.pendingCount);
      return combinedRes;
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
          if (selectedBiz && isSupabaseConfigured()) {
            NetInfo.fetch()
              .then(async (net) => {
                if (net.isConnected && mounted) {
                  await runBidirectionalSync(selectedBiz.id, storedUserId);
                }
              })
              .catch(() => {});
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
    if (!activeBusiness || !user) return null;
    return runBidirectionalSync(activeBusiness.id, user.id);
  }, [activeBusiness, user, runBidirectionalSync]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const connected = Boolean(state.isConnected);
      setIsOnline(connected);
      if (connected && wasOfflineRef.current && activeBusiness && user) {
        runBidirectionalSync(activeBusiness.id, user.id).catch(() => {});
      }
      wasOfflineRef.current = !connected;
    });
    return () => unsubscribe();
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
          })
          .catch(() => {});
      }, 1500);
    }
  }, [activeBusiness, isOnline, user]);

  const setSessionUser = useCallback(
    async (profile: UserProfile, preferredBusinessId?: string) => {
      await saveSessionUserId(profile.id);
      await loadUserWorkspace(profile.id, preferredBusinessId);
      setDataRevision((v) => v + 1);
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
    },
    [user, loadUserWorkspace]
  );

  const logout = useCallback(async () => {
    if (autoSyncTimerRef.current) {
      clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }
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
  }, []);

  return (
    <AppContext.Provider
      value={{
        isBootstrapping,
        isCloudSyncEnabled,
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
