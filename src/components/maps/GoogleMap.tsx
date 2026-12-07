import React, { useEffect, useRef, useState } from 'react';
import { LatLng } from '@/types/maps';
import { getMapOptions, DEFAULT_MAP_SETTINGS } from '@/config/mapConfig';
import { Loader2 } from 'lucide-react';

interface GoogleMapProps {
  center: LatLng;
  zoom?: number;
  theme?: 'default' | 'fitness' | 'minimal' | 'dark';
  onMapLoad?: (map: google.maps.Map) => void;
  onMapMove?: (bounds: google.maps.LatLngBounds) => void;
  onMapClick?: (event: google.maps.MapMouseEvent) => void;
  onZoomChanged?: (zoom: number) => void;
  children?: React.ReactNode;
  className?: string;
  loading?: boolean;
}

export const GoogleMap: React.FC<GoogleMapProps> = ({
  center,
  zoom = DEFAULT_MAP_SETTINGS.defaultZoom,
  theme = 'fitness',
  onMapLoad,
  onMapMove,
  onMapClick,
  onZoomChanged,
  children,
  className = "w-full h-[400px]",
  loading = false
}) => {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [isMapReady, setIsMapReady] = useState(false);

  const boundsChangeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zoomChangeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep latest callbacks & initial map config in refs so map instance is created once
  const initialCenterRef = useRef(center);
  const initialZoomRef = useRef(zoom);
  const initialThemeRef = useRef(theme);
  const onMapLoadRef = useRef(onMapLoad);
  const onMapMoveRef = useRef(onMapMove);
  const onMapClickRef = useRef(onMapClick);
  const onZoomChangedRef = useRef(onZoomChanged);

  useEffect(() => {
    onMapLoadRef.current = onMapLoad;
  }, [onMapLoad]);

  useEffect(() => {
    onMapMoveRef.current = onMapMove;
  }, [onMapMove]);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  useEffect(() => {
    onZoomChangedRef.current = onZoomChanged;
  }, [onZoomChanged]);

  // Initialize map once on mount and clean up listeners only on unmount
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;

    if (typeof google === 'undefined' || !google.maps) {
      console.error('Google Maps API not loaded');
      return;
    }

    let createdMap: google.maps.Map | null = null;

    try {
      const mapOptions = getMapOptions(initialThemeRef.current, {
        defaultCenter: initialCenterRef.current,
        defaultZoom: initialZoomRef.current,
      });

      createdMap = new google.maps.Map(mapRef.current, mapOptions);
      mapInstanceRef.current = createdMap;

      google.maps.event.addListenerOnce(createdMap, 'idle', () => {
        setIsMapReady(true);
        if (createdMap) {
          onMapLoadRef.current?.(createdMap);
        }
      });

      setMap(createdMap);
    } catch (error) {
      console.error('Failed to initialize Google Map:', error);
    }

    return () => {
      if (boundsChangeTimeoutRef.current) {
        clearTimeout(boundsChangeTimeoutRef.current);
        boundsChangeTimeoutRef.current = null;
      }
      if (zoomChangeTimeoutRef.current) {
        clearTimeout(zoomChangeTimeoutRef.current);
        zoomChangeTimeoutRef.current = null;
      }
      if (mapInstanceRef.current) {
        google.maps.event.clearInstanceListeners(mapInstanceRef.current);
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Attach/detach bounds_changed listener without recreating the map
  useEffect(() => {
    if (!map || !isMapReady || !onMapMove) return;

    const listener = map.addListener('bounds_changed', () => {
      if (boundsChangeTimeoutRef.current) {
        clearTimeout(boundsChangeTimeoutRef.current);
      }
      boundsChangeTimeoutRef.current = setTimeout(() => {
        try {
          const bounds = map.getBounds();
          if (bounds && typeof bounds.getCenter === 'function') {
            onMapMoveRef.current?.(bounds);
          }
        } catch (error) {
          console.error('Error getting map bounds:', error);
        }
      }, 500);
    });

    return () => {
      if (boundsChangeTimeoutRef.current) {
        clearTimeout(boundsChangeTimeoutRef.current);
        boundsChangeTimeoutRef.current = null;
      }
      listener.remove();
    };
  }, [map, isMapReady, onMapMove]);

  // Attach/detach zoom_changed listener without recreating the map
  useEffect(() => {
    if (!map || !onZoomChanged) return;

    const listener = map.addListener('zoom_changed', () => {
      if (zoomChangeTimeoutRef.current) {
        clearTimeout(zoomChangeTimeoutRef.current);
      }
      zoomChangeTimeoutRef.current = setTimeout(() => {
        const currentZoom = map.getZoom();
        if (currentZoom !== undefined) {
          onZoomChangedRef.current?.(currentZoom);
        }
      }, 300);
    });

    return () => {
      if (zoomChangeTimeoutRef.current) {
        clearTimeout(zoomChangeTimeoutRef.current);
        zoomChangeTimeoutRef.current = null;
      }
      listener.remove();
    };
  }, [map, onZoomChanged]);

  // Attach/detach click listener without recreating the map
  useEffect(() => {
    if (!map || !onMapClick) return;

    const listener = map.addListener('click', (event: google.maps.MapMouseEvent) => {
      onMapClickRef.current?.(event);
    });

    return () => {
      listener.remove();
    };
  }, [map, onMapClick]);

  // Update map center when prop changes
  useEffect(() => {
    if (map && center && isMapReady) {
      map.panTo(center);
    }
  }, [map, center, isMapReady]);

  // Update zoom when prop changes
  useEffect(() => {
    if (map && isMapReady) {
      map.setZoom(zoom);
    }
  }, [map, zoom, isMapReady]);

  return (
    <div className={`relative ${className}`}>
      <div ref={mapRef} className="w-full h-full rounded-lg" />

      {(loading || !isMapReady) && (
        <div className="absolute inset-0 bg-background/80 backdrop-blur-sm rounded-lg flex items-center justify-center">
          <div className="text-center">
            <Loader2 className="h-8 w-8 animate-spin mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">
              {loading ? 'Loading map data...' : 'Initializing map...'}
            </p>
          </div>
        </div>
      )}

      {map && isMapReady && children}
    </div>
  );
};
