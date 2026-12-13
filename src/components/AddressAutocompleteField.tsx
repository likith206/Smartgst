import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { findStateByName, IndianState } from '../constants/indianStates';
import { MapPickerModal } from './MapPickerModal';

interface LocationSuggestion {
  id: string;
  title: string;
  subtitle: string;
  fullAddress: string;
  stateName?: string;
  distanceKm?: number;
}

interface AddressAutocompleteFieldProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  onSelectSuggestion?: (address: string, matchedState?: IndianState) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
}

const TOMTOM_API_KEY = (process.env.EXPO_PUBLIC_TOMTOM_API_KEY || '').trim();

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(km: number | undefined): string {
  if (km === undefined || !Number.isFinite(km)) return '';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

export const AddressAutocompleteField: React.FC<
  AddressAutocompleteFieldProps
> = ({
  label,
  value,
  onChangeText,
  onSelectSuggestion,
  placeholder = 'Start typing street, area, city, or PIN...',
  required,
  error,
}) => {
  const { theme } = useTheme();
  const c = theme.colors;

  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [focused, setFocused] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [userCoords, setUserCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const skipNextFetchRef = useRef(false);

  // Obtain user's GPS position silently if permission was already granted or ask when focused
  const ensureUserCoords = React.useCallback(async (promptIfNeeded: boolean) => {
    if (userCoords) return userCoords;
    try {
      const currentPerm = await Location.getForegroundPermissionsAsync();
      let granted = currentPerm.granted;
      if (!granted && promptIfNeeded) {
        const req = await Location.requestForegroundPermissionsAsync();
        granted = req.granted;
      }
      if (!granted) return null;

      const last = await Location.getLastKnownPositionAsync();
      if (last?.coords) {
        const coords = {
          latitude: last.coords.latitude,
          longitude: last.coords.longitude,
        };
        setUserCoords(coords);
        return coords;
      }

      const fresh = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const coords = {
        latitude: fresh.coords.latitude,
        longitude: fresh.coords.longitude,
      };
      setUserCoords(coords);
      return coords;
    } catch {
      return null;
    }
  }, [userCoords]);

  useEffect(() => {
    let active = true;
    Location.getForegroundPermissionsAsync()
      .then(async (perm) => {
        if (!perm.granted || !active) return;
        const last = await Location.getLastKnownPositionAsync();
        if (last?.coords && active) {
          setUserCoords({
            latitude: last.coords.latitude,
            longitude: last.coords.longitude,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const query = value.trim();
    if (!focused || query.length < 3) {
      const clearTimer = setTimeout(() => {
        setSuggestions([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(clearTimer);
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const coords = userCoords || (await ensureUserCoords(false));

        // 1. TomTom Fuzzy Search (when configured) biased nearest to user's GPS
        if (TOMTOM_API_KEY) {
          const bias = coords ? `&lat=${coords.latitude}&lon=${coords.longitude}` : '';
          const ttUrl = `https://api.tomtom.com/search/2/search/${encodeURIComponent(
            query
          )}.json?key=${encodeURIComponent(
            TOMTOM_API_KEY
          )}&countrySet=IN&limit=8${bias}`;
          const ttRes = await fetch(ttUrl, { signal: controller.signal });
          if (ttRes.ok) {
            const ttJson = await ttRes.json();
            if (Array.isArray(ttJson.results) && ttJson.results.length > 0) {
              const mapped: LocationSuggestion[] = ttJson.results.map(
                (r: any, idx: number) => {
                  const poiName = r.poi?.name;
                  const freeform = r.address?.freeformAddress || '';
                  const title = poiName || freeform.split(',')[0] || query;
                  const fullAddress =
                    poiName && freeform && !freeform.includes(poiName)
                      ? `${poiName}, ${freeform}`
                      : freeform || title;
                  const lat = Number(r.position?.lat);
                  const lon = Number(r.position?.lon);
                  const distanceKm =
                    coords && Number.isFinite(lat) && Number.isFinite(lon)
                      ? haversineKm(coords.latitude, coords.longitude, lat, lon)
                      : undefined;
                  return {
                    id: String(r.id || idx),
                    title,
                    subtitle: fullAddress,
                    fullAddress,
                    stateName: r.address?.countrySubdivision,
                    distanceKm,
                  };
                }
              );
              mapped.sort((a, b) => {
                if (a.distanceKm !== undefined && b.distanceKm !== undefined) {
                  return a.distanceKm - b.distanceKm;
                }
                return 0;
              });
              setSuggestions(mapped.slice(0, 6));
              setLoading(false);
              return;
            }
          }
        }

        // 2. Fallback to Nominatim if TomTom fails or quota runs out
        let biasParams = '';
        if (coords) {
          const delta = 0.8;
          const left = (coords.longitude - delta).toFixed(4);
          const right = (coords.longitude + delta).toFixed(4);
          const top = (coords.latitude + delta).toFixed(4);
          const bottom = (coords.latitude - delta).toFixed(4);
          biasParams = `&viewbox=${left},${top},${right},${bottom}&bounded=0`;
        }

        const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=in&limit=8${biasParams}&q=${encodeURIComponent(
          query
        )}`;
        const res = await fetch(nomUrl, {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'SmartGST-MobileApp/1.0',
          },
        });
        if (!res.ok) {
          setSuggestions([]);
          return;
        }
        const data = await res.json();
        if (Array.isArray(data)) {
          const mapped: LocationSuggestion[] = data.map((item: any) => {
            const addr = item.address || {};
            const stateRaw: string | undefined = addr.state;
            const mainParts = [
              addr.road || addr.suburb || addr.neighbourhood || addr.village,
              addr.city || addr.town || addr.county || addr.state_district,
            ].filter(Boolean);
            const title =
              mainParts.length > 0
                ? mainParts.join(', ')
                : String(item.display_name || '').split(',')[0];

            const lat = Number(item.lat);
            const lon = Number(item.lon);
            const distanceKm =
              coords && Number.isFinite(lat) && Number.isFinite(lon)
                ? haversineKm(coords.latitude, coords.longitude, lat, lon)
                : undefined;

            return {
              id: String(item.place_id),
              title,
              subtitle: item.display_name || '',
              fullAddress: item.display_name || title,
              stateName: stateRaw,
              distanceKm,
            };
          });

          // Prioritize nearest locations first when user GPS is available
          mapped.sort((a, b) => {
            if (a.distanceKm !== undefined && b.distanceKm !== undefined) {
              return a.distanceKm - b.distanceKm;
            }
            return 0;
          });

          setSuggestions(mapped.slice(0, 6));
        }
      } catch {
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, focused, userCoords, ensureUserCoords]);

  const handlePick = (item: LocationSuggestion) => {
    skipNextFetchRef.current = true;
    setSuggestions([]);
    setFocused(false);
    onChangeText(item.fullAddress);

    let matchedState: IndianState | undefined;
    if (item.stateName) {
      matchedState = findStateByName(item.stateName);
    } else {
      const parts = item.fullAddress.split(',').map((s) => s.trim());
      for (const p of parts) {
        const found = findStateByName(p);
        if (found) {
          matchedState = found;
          break;
        }
      }
    }
    onSelectSuggestion?.(item.fullAddress, matchedState);
  };

  const handleUseCurrentLocation = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Location Permission Needed',
          'Allow location permission to auto-detect your nearest address.'
        );
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const coords = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
      setUserCoords(coords);

      if (TOMTOM_API_KEY) {
        const ttUrl = `https://api.tomtom.com/search/2/reverseGeocode/${coords.latitude},${coords.longitude}.json?key=${encodeURIComponent(
          TOMTOM_API_KEY
        )}&radius=100`;
        const ttRes = await fetch(ttUrl);
        if (ttRes.ok) {
          const ttJson = await ttRes.json();
          const addrObj = ttJson?.addresses?.[0]?.address;
          if (addrObj?.freeformAddress) {
            skipNextFetchRef.current = true;
            onChangeText(addrObj.freeformAddress);
            const matchedState = addrObj.countrySubdivision
              ? findStateByName(addrObj.countrySubdivision)
              : undefined;
            onSelectSuggestion?.(addrObj.freeformAddress, matchedState);
            return;
          }
        }
      }

      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords.latitude}&lon=${coords.longitude}&addressdetails=1`;
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SmartGST-MobileApp/1.0',
        },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.display_name) {
          skipNextFetchRef.current = true;
          onChangeText(data.display_name);
          const matchedState = data.address?.state
            ? findStateByName(data.address.state)
            : undefined;
          onSelectSuggestion?.(data.display_name, matchedState);
          return;
        }
      }

      const nativeRes = await Location.reverseGeocodeAsync(coords);
      if (nativeRes[0]) {
        const g = nativeRes[0];
        const addr = [
          g.name,
          g.street,
          g.district,
          g.city,
          g.region,
          g.postalCode,
        ]
          .filter(Boolean)
          .join(', ');
        skipNextFetchRef.current = true;
        onChangeText(addr);
        const matchedState = g.region ? findStateByName(g.region) : undefined;
        onSelectSuggestion?.(addr, matchedState);
      }
    } catch {
      Alert.alert('Location Unavailable', 'Could not fetch current location.');
    } finally {
      setLocating(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: c.textSecondary }]}>
          {label}
          {required ? <Text style={{ color: c.danger }}> *</Text> : null}
        </Text>
        <View style={styles.quickActions}>
          <TouchableOpacity
            onPress={handleUseCurrentLocation}
            style={[styles.miniPill, { backgroundColor: c.accentLight }]}
          >
            {locating ? (
              <ActivityIndicator size="small" color={c.accent} />
            ) : (
              <Ionicons name="locate-outline" size={13} color={c.accent} />
            )}
            <Text style={{ color: c.accent, fontWeight: '700', fontSize: 11.5 }}>
              Near Me
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={async () => {
              await ensureUserCoords(true);
              setMapOpen(true);
            }}
            style={[styles.miniPill, { backgroundColor: c.primaryLight }]}
          >
            <Ionicons name="map-outline" size={13} color={c.primary} />
            <Text style={{ color: c.primary, fontWeight: '700', fontSize: 11.5 }}>
              Pick on Map
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View
        style={[
          styles.inputBox,
          {
            backgroundColor: c.inputBg,
            borderColor: error ? c.danger : focused ? c.primary : c.border,
          },
        ]}
      >
        <Ionicons
          name="location-outline"
          size={18}
          color={c.primary}
          style={{ marginTop: 12 }}
        />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={() => {
            setFocused(true);
            ensureUserCoords(true);
          }}
          placeholder={placeholder}
          placeholderTextColor={c.textMuted}
          multiline
          style={[styles.input, { color: c.text }]}
        />
        {loading ? (
          <ActivityIndicator
            size="small"
            color={c.primary}
            style={{ marginTop: 12 }}
          />
        ) : value.length > 0 ? (
          <TouchableOpacity
            onPress={() => {
              onChangeText('');
              setSuggestions([]);
            }}
            style={{ marginTop: 11 }}
          >
            <Ionicons name="close-circle" size={18} color={c.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {error ? (
        <Text style={[styles.err, { color: c.danger }]}>{error}</Text>
      ) : (
        <Text style={[styles.helper, { color: c.textMuted }]}>
          {userCoords
            ? 'Prioritizing locations nearest to you • Or tap Pick on Map'
            : 'Type 3+ characters to search locations or tap Pick on Map'}
        </Text>
      )}

      {suggestions.length > 0 ? (
        <View
          style={[
            styles.dropdown,
            { backgroundColor: c.surface, borderColor: c.border },
          ]}
        >
          {suggestions.map((item) => {
            const distLabel = formatDistance(item.distanceKm);
            return (
              <TouchableOpacity
                key={item.id}
                activeOpacity={0.75}
                onPress={() => handlePick(item)}
                style={[styles.sugRow, { borderBottomColor: c.border }]}
              >
                <Ionicons name="pin-outline" size={16} color={c.accent} />
                <View style={{ flex: 1 }}>
                  <View style={styles.sugTitleRow}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: c.text,
                        fontWeight: '700',
                        fontSize: 13.5,
                        flex: 1,
                      }}
                    >
                      {item.title}
                    </Text>
                    {distLabel ? (
                      <Text
                        style={{
                          color: c.primary,
                          fontSize: 11,
                          fontWeight: '700',
                        }}
                      >
                        {distLabel}
                      </Text>
                    ) : null}
                  </View>
                  <Text
                    numberOfLines={2}
                    style={{ color: c.textMuted, fontSize: 11.5, marginTop: 1 }}
                  >
                    {item.subtitle}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      <MapPickerModal
        visible={mapOpen}
        initialCoords={userCoords}
        onClose={() => setMapOpen(false)}
        onConfirm={(res) => {
          skipNextFetchRef.current = true;
          setUserCoords({ latitude: res.latitude, longitude: res.longitude });
          setSuggestions([]);
          setFocused(false);
          onChangeText(res.address);
          onSelectSuggestion?.(res.address, res.matchedState);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { marginBottom: 12 },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
    gap: 8,
  },
  label: { fontSize: 13, fontWeight: '600' },
  quickActions: { flexDirection: 'row', gap: 6 },
  miniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 99,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    gap: 8,
    minHeight: 54,
  },
  input: {
    flex: 1,
    fontSize: 14.5,
    paddingVertical: 10,
    minHeight: 52,
    textAlignVertical: 'top',
  },
  err: { fontSize: 12, marginTop: 4, fontWeight: '500' },
  helper: { fontSize: 11, marginTop: 3 },
  dropdown: {
    borderWidth: 1,
    borderRadius: 10,
    marginTop: 4,
    overflow: 'hidden',
  },
  sugRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sugTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
});
