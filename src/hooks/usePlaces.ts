import { useState, useEffect, useCallback } from 'react';
import { PlacesService } from '@/services/PlacesService';
import { LatLng, Gym, GymDetails } from '@/types/maps';
import { gymCache, memoryMonitor } from '@/utils/performanceUtils';
import { useDebouncedCallback } from '@/hooks/useDebounce';

export interface UsePlacesOptions {
  autoSearch?: boolean;
  radius?: number;
}

export interface UsePlacesReturn {
  gyms: Gym[];
  loading: boolean;
  error: string | null;
  searchGyms: (location: LatLng, radius?: number) => Promise<void>;
  searchInBounds: (bounds: google.maps.LatLngBounds) => void;
  getGymDetails: (placeId: string) => Promise<GymDetails | null>;
  clearError: () => void;
  clearGyms: () => void;
}

export const usePlaces = (
  map: google.maps.Map | null,
  options: UsePlacesOptions = {}
): UsePlacesReturn => {
  const [gyms, setGyms] = useState<Gym[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placesService, setPlacesService] = useState<PlacesService | null>(null);

  const { radius = 10000 } = options;

  // Re-initialize Places service whenever map instance changes
  useEffect(() => {
    if (!map) {
      setPlacesService(null);
      return;
    }
    const service = PlacesService.getInstance();
    service.initialize(map);
    setPlacesService(service);
  }, [map]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const clearGyms = useCallback(() => {
    setGyms([]);
  }, []);

  const searchGyms = useCallback(async (location: LatLng, searchRadius?: number) => {
    if (!placesService) {
      setError('Places service not initialized');
      return;
    }

    const searchRadiusValue = searchRadius || radius;

    const cachedResults = gymCache.get(location.lat, location.lng, searchRadiusValue);
    if (cachedResults) {
      setGyms(cachedResults);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const results = await placesService.searchNearbyGyms(location, searchRadiusValue);
      gymCache.set(location.lat, location.lng, searchRadiusValue, results);
      setGyms(results);

      if (import.meta.env.DEV) {
        memoryMonitor.logMemoryUsage('Gym Search');
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to search for gyms';
      console.error('Gym search failed:', err);
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  }, [placesService, radius]);

  // Debounce bounds search to prevent excessive API calls
  const debouncedSearchInBounds = useCallback(async (bounds: google.maps.LatLngBounds) => {
    if (!placesService) {
      setError('Places service not initialized');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const results = await placesService.searchGymsInBounds(bounds);
      setGyms(results);

      if (import.meta.env.DEV) {
        memoryMonitor.logMemoryUsage('Bounds Search');
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to search for gyms in area';
      setError(errorMessage);
      console.error('Gym bounds search error:', err);
    } finally {
      setLoading(false);
    }
  }, [placesService]);

  const searchInBounds = useDebouncedCallback(debouncedSearchInBounds, 1000);

  const getGymDetails = useCallback(async (placeId: string): Promise<GymDetails | null> => {
    if (!placesService) {
      setError('Places service not initialized');
      return null;
    }

    try {
      return await placesService.getGymDetails(placeId);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to get gym details';
      setError(errorMessage);
      console.error('Gym details error:', err);
      return null;
    }
  }, [placesService]);

  return {
    gyms,
    loading,
    error,
    searchGyms,
    searchInBounds,
    getGymDetails,
    clearError,
    clearGyms,
  };
};
