import React, { useCallback, useEffect, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  type MapCameraChangedEvent,
  type MapCameraProps,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import { Crosshair, MapPin } from 'lucide-react';
import type { GccCountryCode } from '../../lib/currency';

const COUNTRY_DEFAULT_COORDS: Record<GccCountryCode, { lat: number; lng: number }> = {
  EG: { lat: 30.0444, lng: 31.2357 },
  SA: { lat: 24.7136, lng: 46.6753 },
  AE: { lat: 25.2048, lng: 55.2708 },
  KW: { lat: 29.3759, lng: 47.9774 },
  QA: { lat: 25.2854, lng: 51.531 },
  BH: { lat: 26.2285, lng: 50.586 },
  OM: { lat: 23.588, lng: 58.3829 },
};

interface DeliveryMapPickerProps {
  countryCode: GccCountryCode;
  locale: 'ar' | 'en';
  pinnedLat: number | null;
  pinnedLng: number | null;
  onChangeLocation: (lat: number, lng: number) => void;
}

export function DeliveryMapPicker({
  countryCode,
  locale,
  pinnedLat,
  pinnedLng,
  onChangeLocation,
}: DeliveryMapPickerProps) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const fallbackCenter = COUNTRY_DEFAULT_COORDS[countryCode] ?? COUNTRY_DEFAULT_COORDS.EG;

  const [cameraProps, setCameraProps] = useState<MapCameraProps>({
    center: pinnedLat !== null && pinnedLng !== null ? { lat: pinnedLat, lng: pinnedLng } : fallbackCenter,
    zoom: 12,
  });
  const [locating, setLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  useEffect(() => {
    if (pinnedLat === null || pinnedLng === null) {
      const next = COUNTRY_DEFAULT_COORDS[countryCode] ?? COUNTRY_DEFAULT_COORDS.EG;
      setCameraProps({ center: next, zoom: 12 });
    }
  }, [countryCode, pinnedLat, pinnedLng]);

  const handleCameraChanged = useCallback((ev: MapCameraChangedEvent) => {
    setCameraProps(ev.detail);
  }, []);

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const ll = ev.detail.latLng;
      if (ll) {
        setGeoNotice(null);
        onChangeLocation(ll.lat, ll.lng);
      }
    },
    [onChangeLocation],
  );

  const handleUseCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoNotice(
        locale === 'ar'
          ? 'تحديد الموقع التلقائي غير مدعوم في هذا المتصفح، يمكنك الضغط مباشرة على الخريطة.'
          : 'Geolocation is not supported in this browser; please tap the map directly.',
      );
      return;
    }

    setLocating(true);
    setGeoNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        onChangeLocation(lat, lng);
        setCameraProps({ center: { lat, lng }, zoom: 15 });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setGeoNotice(
          locale === 'ar'
            ? 'تعذر الوصول لموقعك التلقائي؛ اضغط على موقعك مباشرة على الخريطة أو اسحب الدبوس.'
            : 'Unable to access GPS automatically; please click on the map or drag the pin.',
        );
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const markerPosition =
    pinnedLat !== null && pinnedLng !== null ? { lat: pinnedLat, lng: pinnedLng } : fallbackCenter;

  return (
    <div className="space-y-3 pt-2 border-t border-[#24211D]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[#E5DEC9]">
          <MapPin className="w-4 h-4 text-[#C9A96E]" aria-hidden="true" />
          <span>
            {locale === 'ar'
              ? 'تحديد موقع التوصيل على الخريطة (اضغط على الخريطة أو اسحب الدبوس)'
              : 'Pin Delivery Location on Map (click map or drag the pin)'}
          </span>
        </div>

        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-[#C9A96E]/60 text-[#C9A96E] hover:bg-[#C9A96E] hover:text-[#0B0B0C] transition-colors disabled:opacity-50"
        >
          <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {locating
              ? locale === 'ar'
                ? 'جاري التحديد...'
                : 'Locating...'
              : locale === 'ar'
              ? 'تحديد موقعي الحالي (GPS)'
              : 'Use My Current Location'}
          </span>
        </button>
      </div>

      {geoNotice && <p className="text-xs text-[#D8B47C]">{geoNotice}</p>}

      {apiKey ? (
        <div className="w-full h-[280px] sm:h-[320px] border border-[#2C2822] bg-[#0B0B0C] overflow-hidden">
          <APIProvider apiKey={apiKey} libraries={['marker']} language={locale === 'ar' ? 'ar' : 'en'} region={countryCode}>
            <GoogleMap
              {...cameraProps}
              mapId="DEMO_MAP_ID"
              gestureHandling="greedy"
              onCameraChanged={handleCameraChanged}
              onClick={handleMapClick}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <AdvancedMarker
                position={markerPosition}
                draggable
                onDragEnd={(ev) => {
                  const ll = ev.latLng;
                  if (ll) {
                    setGeoNotice(null);
                    onChangeLocation(ll.lat(), ll.lng());
                  }
                }}
                title={locale === 'ar' ? 'موقع التسليم' : 'Delivery Location'}
              >
                <Pin background="#C9A96E" borderColor="#0B0B0C" glyphColor="#0B0B0C" />
              </AdvancedMarker>
            </GoogleMap>
          </APIProvider>
        </div>
      ) : (
        <div className="w-full p-4 border border-[#2C2822] bg-[#0B0B0C] text-xs text-[#A39A8A]">
          {locale === 'ar'
            ? 'خريطة تحديد الموقع غير مفعلة حالياً لعدم توفر مفتاح Google Maps في البيئة.'
            : 'Interactive map unavailable until VITE_GOOGLE_MAPS_API_KEY is configured.'}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8D8477]">
        <span>
          {pinnedLat !== null && pinnedLng !== null
            ? locale === 'ar'
              ? `تم تثبيت الإحداثيات: ${pinnedLat.toFixed(5)}, ${pinnedLng.toFixed(5)}`
              : `Pinned coordinates: ${pinnedLat.toFixed(5)}, ${pinnedLng.toFixed(5)}`
            : locale === 'ar'
            ? 'لم يُحدد موقع دقيق بعد — اسحب الدبوس أو اضغط على الخريطة لتثبيت موقعك.'
            : 'Pin not moved yet — tap map or drag marker to pin your exact spot.'}
        </span>
      </div>
    </div>
  );
}
