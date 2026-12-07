import React, { useEffect, useRef, useState } from 'react';
import { Gym } from '@/types/maps';

interface GymMarkerProps {
  gym: Gym;
  map: google.maps.Map;
  onClick: () => void;
  isSelected: boolean;
}

function createMarkerIcon(selected: boolean): google.maps.Symbol {
  return {
    path: google.maps.SymbolPath.CIRCLE,
    fillColor: selected ? '#ef4444' : '#3b82f6',
    fillOpacity: 0.8,
    strokeColor: '#ffffff',
    strokeWeight: 2,
    scale: 8 * (selected ? 1.2 : 1),
  };
}

export const GymMarker: React.FC<GymMarkerProps> = ({
  gym,
  map,
  onClick,
  isSelected
}) => {
  const [marker, setMarker] = useState<google.maps.Marker | null>(null);
  const onClickRef = useRef(onClick);
  const initialSelectedRef = useRef(isSelected);

  useEffect(() => {
    onClickRef.current = onClick;
  }, [onClick]);

  // Create gym marker once per map/gym without putting marker state in deps
  useEffect(() => {
    if (!map) return;

    const newMarker = new google.maps.Marker({
      position: { lat: gym.location.lat, lng: gym.location.lng },
      map,
      title: gym.name,
      icon: createMarkerIcon(initialSelectedRef.current),
      animation: google.maps.Animation.DROP,
    });

    const clickListener = newMarker.addListener('click', () => {
      onClickRef.current();
    });

    setMarker(newMarker);

    return () => {
      clickListener.remove();
      newMarker.setMap(null);
      setMarker(null);
    };
  }, [map, gym.id, gym.name, gym.location.lat, gym.location.lng]);

  // Update marker appearance when selection changes
  useEffect(() => {
    if (!marker) return;

    marker.setIcon(createMarkerIcon(isSelected));
    if (!isSelected) {
      marker.setAnimation(null);
      return;
    }

    marker.setAnimation(google.maps.Animation.BOUNCE);
    const timer = setTimeout(() => {
      marker.setAnimation(null);
    }, 1500);

    return () => {
      clearTimeout(timer);
    };
  }, [marker, isSelected]);

  // Update marker position if gym location changes
  useEffect(() => {
    if (marker) {
      marker.setPosition({ lat: gym.location.lat, lng: gym.location.lng });
    }
  }, [marker, gym.location]);

  return null;
};
