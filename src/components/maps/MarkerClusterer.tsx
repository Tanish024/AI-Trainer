import React, { useEffect, useRef } from 'react';
import { Gym } from '@/types/maps';

interface MarkerClustererProps {
  map: google.maps.Map;
  gyms: Gym[];
  onGymClick: (gym: Gym) => void;
  selectedGymId?: string;
}

function createMarkerIcon(gym: Gym, isSelected: boolean): google.maps.Symbol {
  let color = '#6b7280';
  if (isSelected) color = '#ef4444';
  else if (gym.rating >= 4.5) color = '#10b981';
  else if (gym.rating >= 4.0) color = '#f59e0b';
  else if (gym.rating >= 3.0) color = '#3b82f6';

  return {
    path: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
    fillColor: color,
    fillOpacity: 0.9,
    strokeColor: '#ffffff',
    strokeWeight: 2,
    scale: isSelected ? 1.3 : 1,
    anchor: new google.maps.Point(12, 24),
  };
}

export const MarkerClusterer: React.FC<MarkerClustererProps> = ({
  map,
  gyms,
  onGymClick,
  selectedGymId
}) => {
  const markersRef = useRef<google.maps.Marker[]>([]);
  const onGymClickRef = useRef(onGymClick);
  const selectedGymIdRef = useRef(selectedGymId);

  useEffect(() => {
    onGymClickRef.current = onGymClick;
  }, [onGymClick]);

  useEffect(() => {
    selectedGymIdRef.current = selectedGymId;
  }, [selectedGymId]);

  // Create markers for gyms cleanly when map or gyms change
  useEffect(() => {
    markersRef.current.forEach((marker) => {
      google.maps.event.clearInstanceListeners(marker);
      marker.setMap(null);
    });
    markersRef.current = [];

    const newMarkers = gyms.map((gym) => {
      const isSelected = gym.id === selectedGymIdRef.current;

      const marker = new google.maps.Marker({
        position: { lat: gym.location.lat, lng: gym.location.lng },
        map,
        title: `${gym.name} (${gym.rating}⭐)`,
        icon: createMarkerIcon(gym, isSelected),
        animation: isSelected ? google.maps.Animation.BOUNCE : undefined,
      });

      marker.addListener('click', () => {
        onGymClickRef.current(gym);
      });

      marker.addListener('mouseover', () => {
        const currentlySelected = gym.id === selectedGymIdRef.current;
        marker.setIcon({
          ...createMarkerIcon(gym, currentlySelected),
          scale: currentlySelected ? 1.4 : 1.1,
        });
      });

      marker.addListener('mouseout', () => {
        const currentlySelected = gym.id === selectedGymIdRef.current;
        marker.setIcon(createMarkerIcon(gym, currentlySelected));
      });

      return marker;
    });

    markersRef.current = newMarkers;

    return () => {
      markersRef.current.forEach((marker) => {
        google.maps.event.clearInstanceListeners(marker);
        marker.setMap(null);
      });
      markersRef.current = [];
    };
  }, [map, gyms]);

  // Update selected marker icon and bounce animation cleanly
  useEffect(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    markersRef.current.forEach((marker, index) => {
      const gym = gyms[index];
      if (!gym) return;

      const isSelected = gym.id === selectedGymId;
      marker.setIcon(createMarkerIcon(gym, isSelected));

      if (isSelected) {
        marker.setAnimation(google.maps.Animation.BOUNCE);
        timers.push(
          setTimeout(() => {
            marker.setAnimation(null);
          }, 1500)
        );
      } else {
        marker.setAnimation(null);
      }
    });

    return () => {
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, [selectedGymId, gyms]);

  return null;
};
