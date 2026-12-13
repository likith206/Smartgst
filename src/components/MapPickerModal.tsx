import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { AppButton } from './CommonUI';
import { findStateByName, IndianState } from '../constants/indianStates';

interface MapPickerModalProps {
  visible: boolean;
  initialCoords?: { latitude: number; longitude: number } | null;
  onClose: () => void;
  onConfirm: (result: {
    address: string;
    latitude: number;
    longitude: number;
    matchedState?: IndianState;
  }) => void;
}

interface SearchResultItem {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  stateName?: string;
}

const DEFAULT_INDIA_COORDS = { latitude: 12.9716, longitude: 77.5946 };
const TOMTOM_API_KEY = (process.env.EXPO_PUBLIC_TOMTOM_API_KEY || '').trim();
const MapWebView = WebView as unknown as React.ComponentType<any>;

function safeCoord(val: number, fallback: number): number {
  return Number.isFinite(val) ? val : fallback;
}

export const MapPickerModal: React.FC<MapPickerModalProps> = ({
  visible,
  initialCoords,
  onClose,
  onConfirm,
}) => {
  const { theme } = useTheme();
  const c = theme.colors;
  const webRef = useRef<{ injectJavaScript: (script: string) => void } | null>(
    null
  );

  const [coords, setCoords] = useState(initialCoords || DEFAULT_INDIA_COORDS);
  const [resolvedAddress, setResolvedAddress] = useState('');
  const [resolvedState, setResolvedState] = useState<IndianState | undefined>();
  const [resolving, setResolving] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [searching, setSearching] = useState(false);

  const reverseGeocode = async (lat: number, lng: number) => {
    setResolving(true);
    try {
      // 1. TomTom Reverse Geocode API (if configured)
      if (TOMTOM_API_KEY) {
        const ttUrl = `https://api.tomtom.com/search/2/reverseGeocode/${lat},${lng}.json?key=${encodeURIComponent(
          TOMTOM_API_KEY
        )}&radius=100`;
        const ttRes = await fetch(ttUrl);
        if (ttRes.ok) {
          const ttJson = await ttRes.json();
          const addrObj = ttJson?.addresses?.[0]?.address;
          if (addrObj?.freeformAddress) {
            setResolvedAddress(addrObj.freeformAddress);
            const stateRaw: string | undefined = addrObj.countrySubdivision;
            setResolvedState(stateRaw ? findStateByName(stateRaw) : undefined);
            setResolving(false);
            return;
          }
        }
      }

      // 2. Fallback to Nominatim if TomTom fails/quota exceeded
      const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`;
      const res = await fetch(nomUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SmartGST-MobileApp/1.0',
        },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.display_name) {
          setResolvedAddress(data.display_name);
          const stateRaw: string | undefined = data.address?.state;
          setResolvedState(stateRaw ? findStateByName(stateRaw) : undefined);
          setResolving(false);
          return;
        }
      }

      // 3. Native geocoder fallback
      const nativeRes = await Location.reverseGeocodeAsync({
        latitude: lat,
        longitude: lng,
      });
      if (nativeRes[0]) {
        const g = nativeRes[0];
        const parts = [
          g.name,
          g.street,
          g.district,
          g.city,
          g.region,
          g.postalCode,
        ].filter(Boolean);
        setResolvedAddress(parts.join(', '));
        setResolvedState(g.region ? findStateByName(g.region) : undefined);
      }
    } catch {
      setResolvedAddress(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    } finally {
      setResolving(false);
    }
  };

  const centerOnCurrentLocation = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const next = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
      setCoords(next);
      webRef.current?.injectJavaScript(
        `if(window.movePin){window.movePin(${next.latitude}, ${next.longitude}, 16);} true;`
      );
      reverseGeocode(next.latitude, next.longitude);
    } catch {
      // Keep current coordinates
    }
  };

  useEffect(() => {
    if (!visible) return;
    let active = true;
    const t = setTimeout(() => {
      if (!active) return;
      setSearchResults([]);
      if (initialCoords) {
        setCoords(initialCoords);
        reverseGeocode(initialCoords.latitude, initialCoords.longitude);
      } else {
        centerOnCurrentLocation();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [visible, initialCoords]);

  useEffect(() => {
    const q = searchText.trim();
    if (!visible || q.length < 3) {
      const t = setTimeout(() => setSearchResults([]), 0);
      return () => clearTimeout(t);
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        // TomTom Fuzzy Search biased to user's location (when configured)
        if (TOMTOM_API_KEY) {
          const ttUrl = `https://api.tomtom.com/search/2/search/${encodeURIComponent(
            q
          )}.json?key=${encodeURIComponent(
            TOMTOM_API_KEY
          )}&countrySet=IN&limit=6&lat=${coords.latitude}&lon=${coords.longitude}`;
          const ttRes = await fetch(ttUrl, { signal: controller.signal });
          if (ttRes.ok) {
            const ttJson = await ttRes.json();
            if (Array.isArray(ttJson.results) && ttJson.results.length > 0) {
              setSearchResults(
                ttJson.results.map((r: any, idx: number) => {
                  const poiName = r.poi?.name;
                  const freeform = r.address?.freeformAddress || '';
                  const title = poiName || freeform.split(',')[0] || q;
                  const displayName =
                    poiName && freeform && !freeform.includes(poiName)
                      ? `${poiName}, ${freeform}`
                      : freeform || title;
                  return {
                    id: String(r.id || idx),
                    name: title,
                    displayName,
                    lat: Number(r.position?.lat),
                    lon: Number(r.position?.lon),
                    stateName: r.address?.countrySubdivision,
                  };
                })
              );
              setSearching(false);
              return;
            }
          }
        }

        // Fallback to Nominatim
        const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=6&addressdetails=1&q=${encodeURIComponent(
          q
        )}`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'SmartGST-MobileApp/1.0',
          },
        });
        if (!res.ok) return;
        const arr = await res.json();
        if (Array.isArray(arr)) {
          setSearchResults(
            arr.map((it: any) => ({
              id: String(it.place_id),
              name:
                it.name ||
                String(it.display_name || '').split(',')[0] ||
                q,
              displayName: it.display_name || q,
              lat: Number(it.lat),
              lon: Number(it.lon),
              stateName: it.address?.state,
            }))
          );
        }
      } catch {
        // ignore abort/offline
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchText, visible, coords.latitude, coords.longitude]);

  const handleSelectSearchResult = (item: SearchResultItem) => {
    const lat = safeCoord(item.lat, DEFAULT_INDIA_COORDS.latitude);
    const lon = safeCoord(item.lon, DEFAULT_INDIA_COORDS.longitude);
    setSearchResults([]);
    setCoords({ latitude: lat, longitude: lon });
    setResolvedAddress(item.displayName);
    let matched = item.stateName ? findStateByName(item.stateName) : undefined;
    if (!matched) {
      for (const p of item.displayName.split(',').map((s) => s.trim())) {
        const found = findStateByName(p);
        if (found) {
          matched = found;
          break;
        }
      }
    }
    setResolvedState(matched);
    webRef.current?.injectJavaScript(
      `if(window.movePin){window.movePin(${lat}, ${lon}, 17);} true;`
    );
  };

  const safeStartLat = safeCoord(coords.latitude, DEFAULT_INDIA_COORDS.latitude);
  const safeStartLng = safeCoord(coords.longitude, DEFAULT_INDIA_COORDS.longitude);
  const tileLayerUrl = TOMTOM_API_KEY
    ? `https://api.tomtom.com/map/1/tile/basic/main/{z}/{x}/{y}.png?tileSize=512&view=IN&key=${encodeURIComponent(TOMTOM_API_KEY)}`
    : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const tileLayerOptions = TOMTOM_API_KEY
    ? `{ maxZoom: 22, tileSize: 512, zoomOffset: -1, attribution: '&copy; TomTom' }`
    : `{ maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }`;

  const mapHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'self' https://smartgst.app; script-src 'unsafe-inline' https://unpkg.com; style-src 'unsafe-inline' https://unpkg.com; img-src data: https://*.tomtom.com https://tile.openstreetmap.org https://unpkg.com;" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="anonymous" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin="anonymous"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #eef2f6; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var startLat = ${safeStartLat};
    var startLng = ${safeStartLng};
    var map = L.map('map').setView([startLat, startLng], 16);

    L.tileLayer('${tileLayerUrl}', ${tileLayerOptions}).addTo(map);

    var marker = L.marker([startLat, startLng], { draggable: true }).addTo(map);

    function notify(lat, lng) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ lat: lat, lng: lng }));
    }

    map.on('click', function(e) {
      marker.setLatLng(e.latlng);
      notify(e.latlng.lat, e.latlng.lng);
    });

    marker.on('dragend', function() {
      var p = marker.getLatLng();
      notify(p.lat, p.lng);
    });

    window.movePin = function(lat, lng, zoom) {
      marker.setLatLng([lat, lng]);
      map.setView([lat, lng], zoom || 16);
    };
  </script>
</body>
</html>`;

  return (
    <Modal visible={visible} animationType="slide">
      <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }}>
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: c.border }]}>
          <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
            <Ionicons name="arrow-back" size={24} color={c.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: c.text }]}>
              Pick Location on Map
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
              Tap on map or drag pin to select address
            </Text>
          </View>
        </View>

        {/* Search Bar */}
        <View style={[styles.searchSection, { borderBottomColor: c.border }]}>
          <View style={styles.searchRow}>
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              returnKeyType="search"
              placeholder="Search shop, hotel, street, area, or PIN..."
              placeholderTextColor={c.textMuted}
              style={[
                styles.searchInput,
                {
                  backgroundColor: c.inputBg,
                  color: c.text,
                  borderColor: c.border,
                },
              ]}
            />
            {searching ? (
              <ActivityIndicator
                size="small"
                color={c.primary}
                style={{ alignSelf: 'center', marginHorizontal: 6 }}
              />
            ) : searchText ? (
              <TouchableOpacity
                onPress={() => {
                  setSearchText('');
                  setSearchResults([]);
                }}
                style={{ justifyContent: 'center', paddingHorizontal: 6 }}
              >
                <Ionicons name="close-circle" size={20} color={c.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>

          {searchResults.length > 0 ? (
            <View
              style={[
                styles.resultsBox,
                { backgroundColor: c.surface, borderColor: c.border },
              ]}
            >
              {searchResults.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => handleSelectSearchResult(item)}
                  style={[styles.resultRow, { borderBottomColor: c.border }]}
                >
                  <Ionicons name="pin-outline" size={16} color={c.accent} />
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={{ color: c.text, fontWeight: '700', fontSize: 13 }}
                    >
                      {item.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{ color: c.textMuted, fontSize: 11 }}
                    >
                      {item.displayName}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>

        {/* TomTom Map */}
        <View style={{ flex: 1, position: 'relative' }}>
          <MapWebView
            ref={webRef}
            source={{
              html: mapHtml,
              baseUrl: 'https://smartgst.app',
            }}
            originWhitelist={['about:blank', 'https://smartgst.app']}
            javaScriptEnabled
            domStorageEnabled={false}
            onMessage={(event: { nativeEvent: { data: string } }) => {
              try {
                const payload = JSON.parse(event.nativeEvent.data);
                if (
                  typeof payload.lat === 'number' &&
                  typeof payload.lng === 'number'
                ) {
                  setCoords({ latitude: payload.lat, longitude: payload.lng });
                  reverseGeocode(payload.lat, payload.lng);
                }
              } catch {
                // ignore malformed message
              }
            }}
          />

          <TouchableOpacity
            onPress={centerOnCurrentLocation}
            style={[
              styles.gpsFab,
              { backgroundColor: c.surface, borderColor: c.border },
            ]}
          >
            <Ionicons name="locate" size={22} color={c.primary} />
          </TouchableOpacity>
        </View>

        {/* Selected Address Footer */}
        <View
          style={[
            styles.footer,
            { borderTopColor: c.border, backgroundColor: c.surface },
          ]}
        >
          <View style={styles.addrRow}>
            <Ionicons name="location" size={20} color={c.accent} />
            <View style={{ flex: 1 }}>
              {resolving ? (
                <View
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                >
                  <ActivityIndicator size="small" color={c.primary} />
                  <Text style={{ color: c.textMuted }}>Finding address...</Text>
                </View>
              ) : (
                <Text
                  style={{ color: c.text, fontWeight: '600', fontSize: 13.5 }}
                  numberOfLines={3}
                >
                  {resolvedAddress || 'Tap on the map to pick a location'}
                </Text>
              )}
              {resolvedState ? (
                <Text
                  style={{
                    color: c.primary,
                    fontSize: 11.5,
                    fontWeight: '700',
                    marginTop: 2,
                  }}
                >
                  Detected State: {resolvedState.name} ({resolvedState.code})
                </Text>
              ) : null}
            </View>
          </View>

          <AppButton
            title="Confirm This Location"
            icon="checkmark-circle-outline"
            variant="accent"
            disabled={!resolvedAddress || resolving}
            onPress={() => {
              onConfirm({
                address: resolvedAddress,
                latitude: coords.latitude,
                longitude: coords.longitude,
                matchedState: resolvedState,
              });
              onClose();
            }}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  title: { fontSize: 16.5, fontWeight: '800' },
  searchSection: {
    padding: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  searchRow: { flexDirection: 'row', gap: 6 },
  searchInput: {
    flex: 1,
    height: 42,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  resultsBox: {
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  gpsFab: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  footer: {
    padding: 14,
    borderTopWidth: 1,
    gap: 10,
  },
  addrRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
});
