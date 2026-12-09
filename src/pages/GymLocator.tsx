import React, { useState, useEffect, useCallback, useRef } from 'react';
import { MapContainer } from '@/components/maps';
import { GymList } from '@/components/gym';
import { Gym, GymDetails } from '@/types/maps';
import { useGeolocation } from '@/hooks/useGeolocation';
import { usePlaces } from '@/hooks/usePlaces';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  MapPin,
  AlertTriangle,
  Loader2,
  Search,
  Star,
  ExternalLink,
  Navigation,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';

const GymLocator: React.FC = () => {
  const {
    location,
    error: locationError,
    loading: locationLoading,
    supported,
    requestLocation,
    requestPermission,
    clearError: clearLocationError
  } = useGeolocation({ fallbackCity: 'new-york' });

  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [selectedGym, setSelectedGym] = useState<Gym | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const [reviewsGym, setReviewsGym] = useState<Gym | null>(null);
  const [gymDetails, setGymDetails] = useState<GymDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const reviewsRequestIdRef = useRef(0);

  const {
    gyms,
    loading: placesLoading,
    error: placesError,
    searchGyms,
    getGymDetails,
    clearError: clearPlacesError
  } = usePlaces(map);

  // Use user location if available, otherwise fallback to NYC
  const center = location || { lat: 40.7128, lng: -74.0060 };

  // Search for gyms when location and map are available
  useEffect(() => {
    if (!location || !map || hasSearched) return;

    const timer = setTimeout(() => {
      searchGyms(location);
      setHasSearched(true);
    }, 500);

    return () => clearTimeout(timer);
  }, [location, map, searchGyms, hasSearched]);

  const handleMapLoad = useCallback((mapInstance: google.maps.Map) => {
    setMap(mapInstance);
  }, []);

  const handleGymSelect = useCallback((gym: Gym) => {
    setSelectedGym(gym);
  }, []);

  const handleMapMove = useCallback((_bounds: google.maps.LatLngBounds) => {
    // Bounds updates are handled explicitly via "Search Again" to avoid wiping list on marker panTo
  }, []);

  const handleRequestLocation = async () => {
    clearLocationError();
    clearPlacesError();
    await requestLocation();
  };

  const handleRequestPermission = async () => {
    clearLocationError();
    clearPlacesError();
    await requestPermission();
  };

  const handleSearchNearby = async () => {
    if (location) {
      clearPlacesError();
      await searchGyms(location);
    }
  };

  const handleGetDirections = useCallback((gym: Gym) => {
    const placeParam = gym.placeId
      ? `&destination_place_id=${encodeURIComponent(gym.placeId)}`
      : '';
    const url = `https://www.google.com/maps/dir/?api=1&destination=${gym.location.lat},${gym.location.lng}${placeParam}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

  const handleSeeReviews = useCallback(async (gym: Gym) => {
    const requestId = ++reviewsRequestIdRef.current;
    setReviewsGym(gym);
    setGymDetails(null);

    if (!gym.placeId) {
      setLoadingDetails(false);
      toast.info('Detailed Google reviews are unavailable for this gym.');
      return;
    }

    setLoadingDetails(true);
    try {
      const details = await getGymDetails(gym.placeId);
      if (reviewsRequestIdRef.current !== requestId) return;
      setGymDetails(details);
      if (!details) {
        toast.info('Could not load additional reviews right now.');
      }
    } finally {
      if (reviewsRequestIdRef.current === requestId) {
        setLoadingDetails(false);
      }
    }
  }, [getGymDetails]);

  const isLoading = locationLoading || placesLoading;
  const hasError = locationError || placesError;

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold mb-2">Find Local Gyms</h1>
        <p className="text-muted-foreground">
          Discover fitness facilities near you with ratings and reviews
        </p>
      </div>

      {/* Status and Controls */}
      <div className="mb-6">
        {!supported && (
          <Alert className="mb-4">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Geolocation Not Supported</AlertTitle>
            <AlertDescription>
              Your browser doesn't support location services. Using default location.
            </AlertDescription>
          </Alert>
        )}

        {hasError && (
          <Alert className="mb-4">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>{locationError ? 'Location Error' : 'Search Error'}</AlertTitle>
            <AlertDescription className="mb-3">
              {locationError || placesError}
              {locationError && '. Using fallback location instead.'}
              {placesError && (
                <div className="mt-2 text-sm">
                  <strong>Possible solutions:</strong>
                  <ul className="list-disc list-inside mt-1">
                    <li>Check if Places API is enabled in Google Cloud Console</li>
                    <li>Verify API key has proper referrer/API restrictions</li>
                    <li>Ensure billing and quota are active for the Google Cloud project</li>
                  </ul>
                </div>
              )}
            </AlertDescription>
            <div className="flex gap-2">
              <Button onClick={handleRequestLocation} variant="outline" size="sm">
                <MapPin className="h-4 w-4 mr-2" />
                Try Again
              </Button>
              <Button onClick={handleRequestPermission} variant="outline" size="sm">
                Request Permission
              </Button>
              {placesError && (
                <Button
                  onClick={() => {
                    clearPlacesError();
                    if (location) {
                      searchGyms(location);
                    }
                  }}
                  variant="outline"
                  size="sm"
                >
                  Retry Search
                </Button>
              )}
            </div>
          </Alert>
        )}

        {isLoading && (
          <Alert className="mb-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            <AlertTitle>
              {locationLoading ? 'Getting Your Location' : 'Searching for Gyms'}
            </AlertTitle>
            <AlertDescription>
              {locationLoading
                ? 'Please wait while we determine your current location...'
                : 'Finding nearby fitness facilities...'}
            </AlertDescription>
          </Alert>
        )}

        {location && !hasError && !isLoading && (
          <Alert className="mb-4">
            <MapPin className="h-4 w-4" />
            <AlertTitle>Location Found</AlertTitle>
            <AlertDescription className="flex items-center justify-between gap-4">
              <span>
                Found {gyms.length} gym{gyms.length !== 1 ? 's' : ''} near your location
              </span>
              <Button onClick={handleSearchNearby} variant="outline" size="sm">
                <Search className="h-4 w-4 mr-2" />
                Search Again
              </Button>
            </AlertDescription>
          </Alert>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Map Section */}
        <div className="lg:col-span-2">
          <MapContainer
            center={center}
            gyms={gyms}
            onGymSelect={handleGymSelect}
            onMapMove={handleMapMove}
            onMapLoad={handleMapLoad}
          />
        </div>

        {/* Sidebar for gym list */}
        <div className="lg:col-span-1">
          <div className="bg-card rounded-lg border p-4">
            <GymList
              gyms={gyms}
              selectedGymId={selectedGym?.id}
              onGymSelect={handleGymSelect}
              onSeeReviews={handleSeeReviews}
              onGetDirections={handleGetDirections}
              userLocation={location ?? undefined}
            />
          </div>
        </div>
      </div>

      {/* Gym Details & Reviews Dialog */}
      <Dialog
        open={Boolean(reviewsGym)}
        onOpenChange={(open) => {
          if (!open) {
            reviewsRequestIdRef.current++;
            setReviewsGym(null);
            setGymDetails(null);
            setLoadingDetails(false);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          {reviewsGym && (
            <>
              <DialogHeader>
                <DialogTitle>{reviewsGym.name}</DialogTitle>
                <DialogDescription>{reviewsGym.address}</DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-1.5">
                    <Star className="h-4 w-4 fill-yellow-400 text-yellow-400" />
                    <span className="font-semibold">
                      {(gymDetails?.rating ?? reviewsGym.rating).toFixed(1)}
                    </span>
                    <span className="text-muted-foreground">
                      ({gymDetails?.reviewCount ?? reviewsGym.reviewCount} reviews)
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleGetDirections(reviewsGym)}
                    >
                      <Navigation className="h-3.5 w-3.5 mr-1.5" />
                      Directions
                    </Button>
                    {reviewsGym.placeId && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          window.open(
                            `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(reviewsGym.placeId)}`,
                            '_blank',
                            'noopener,noreferrer'
                          );
                        }}
                      >
                        <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                        Google Maps
                      </Button>
                    )}
                  </div>
                </div>

                {gymDetails?.openingHours && gymDetails.openingHours.length > 0 && (
                  <div className="rounded-md border p-3 text-xs space-y-1">
                    <div className="font-semibold flex items-center gap-1.5 mb-1">
                      <Clock className="h-3.5 w-3.5" />
                      Opening Hours
                    </div>
                    {gymDetails.openingHours.map((line, idx) => (
                      <div key={idx} className="text-muted-foreground">
                        {line}
                      </div>
                    ))}
                  </div>
                )}

                {loadingDetails ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading reviews…
                  </div>
                ) : gymDetails?.reviews && gymDetails.reviews.length > 0 ? (
                  <ScrollArea className="max-h-72 pr-3">
                    <div className="space-y-3">
                      {gymDetails.reviews.map((review, index) => (
                        <div key={index} className="rounded-md border p-3 space-y-1.5">
                          <div className="flex items-center justify-between text-sm">
                            <span className="font-medium">{review.author}</span>
                            <span className="flex items-center gap-1 text-xs">
                              <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />
                              {review.rating}
                            </span>
                          </div>
                          {review.text && (
                            <p className="text-xs text-muted-foreground leading-relaxed">
                              {review.text}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                ) : (
                  <p className="text-sm text-muted-foreground py-4 text-center">
                    No customer reviews returned for this location. Use Google Maps above to view more details.
                  </p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default GymLocator;
