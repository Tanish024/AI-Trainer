import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MapWrapper } from "@/components/maps/MapWrapper";
import { Dumbbell, Instagram, Linkedin, Loader2, MapPin } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

// Simple static trainer dataset; replace with Supabase/Backend fetch if needed
const trainers = [
  {
    name: "Aditi Sharma",
    bio: "Certified strength & conditioning coach; 5+ years helping clients transform safely.",
    instagram: "https://instagram.com/fitwithaditi",
    linkedin: "https://www.linkedin.com/in/aditi-sharma-trainer/",
  },
  {
    name: "Rohan Verma",
    bio: "Personal trainer focused on functional movement and sustainable nutrition.",
    instagram: "https://instagram.com/coachrohan",
    linkedin: "https://www.linkedin.com/in/rohan-verma-trainer/",
  },
  {
    name: "Rohit Sharma",
    bio: "Experienced personal trainer specializing in strength, hypertrophy, and fat loss with a focus on sustainable results.",
    instagram: "https://instagram.com/rohit.in.gym",
    linkedin: "https://www.linkedin.com/in/sharma-rohit-coding/",
  },
];

interface MembershipLocationState {
  planId?: string;
}

interface MiniMapProps {
  position: { lat: number; lng: number };
}

function buildPlaceInfoContent(place: google.maps.places.PlaceResult): HTMLElement {
  const container = document.createElement("div");
  container.style.minWidth = "220px";

  const title = document.createElement("h3");
  title.style.margin = "0 0 4px 0";
  title.style.fontWeight = "600";
  title.textContent = place.name || "Gym";
  container.appendChild(title);

  if (place.vicinity) {
    const vicinity = document.createElement("div");
    vicinity.style.fontSize = "12px";
    vicinity.style.opacity = "0.8";
    vicinity.textContent = place.vicinity;
    container.appendChild(vicinity);
  }

  const rating = document.createElement("div");
  rating.style.fontSize = "12px";
  rating.style.marginTop = "4px";
  rating.textContent = `Rating: ${place.rating ?? "N/A"}`;
  container.appendChild(rating);

  if (place.place_id) {
    const link = document.createElement("a");
    link.href = `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(place.place_id)}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.style.fontSize = "12px";
    link.style.display = "inline-block";
    link.style.marginTop = "6px";
    link.style.color = "#3b82f6";
    link.textContent = "See reviews";
    container.appendChild(link);
  }

  return container;
}

const NearbyGymsMiniMap = ({ position }: MiniMapProps) => {
  const mapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!mapRef.current || typeof google === "undefined" || !google.maps?.places) {
      return;
    }

    let cancelled = false;
    const markers: google.maps.Marker[] = [];
    const infoWindows: google.maps.InfoWindow[] = [];

    const map = new google.maps.Map(mapRef.current, {
      center: position,
      zoom: 14,
    });

    const userMarker = new google.maps.Marker({
      position,
      map,
      title: "You are here",
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 6,
        fillColor: "#3b82f6",
        fillOpacity: 1,
        strokeWeight: 2,
        strokeColor: "white",
      },
    });
    markers.push(userMarker);

    const service = new google.maps.places.PlacesService(map);
    service.nearbySearch(
      {
        location: position,
        radius: 5000,
        type: "gym",
      },
      (results, status) => {
        if (
          cancelled ||
          status !== google.maps.places.PlacesServiceStatus.OK ||
          !results
        ) {
          return;
        }

        results.forEach((place) => {
          const location = place.geometry?.location;
          if (!location) return;

          const marker = new google.maps.Marker({
            map,
            position: location,
            title: place.name,
          });

          const info = new google.maps.InfoWindow({
            content: buildPlaceInfoContent(place),
          });

          marker.addListener("click", () => {
            infoWindows.forEach((iw) => iw.close());
            info.open({ anchor: marker, map });
          });

          markers.push(marker);
          infoWindows.push(info);
        });
      }
    );

    return () => {
      cancelled = true;
      infoWindows.forEach((iw) => iw.close());
      markers.forEach((marker) => {
        google.maps.event.clearInstanceListeners(marker);
        marker.setMap(null);
      });
      google.maps.event.clearInstanceListeners(map);
    };
  }, [position]);

  return <div ref={mapRef} className="h-full w-full" />;
};

const MembershipDetails = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as MembershipLocationState | null;
  const planId = state?.planId;

  const [position, setPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  useEffect(() => {
    let active = true;

    if (!navigator.geolocation) {
      setGeoNotice("Geolocation not supported by your browser. Showing gyms near New Delhi.");
      setPosition({ lat: 28.6139, lng: 77.2090 });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (active) {
          setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        }
      },
      () => {
        if (active) {
          setGeoNotice("Location permission denied. Showing gyms near New Delhi.");
          setPosition({ lat: 28.6139, lng: 77.2090 });
        }
      }
    );

    return () => {
      active = false;
    };
  }, []);

  const selectedPlanTitle = useMemo(() => {
    if (!planId) return undefined;
    if (planId === "basic") return "Basic Membership";
    if (planId === "premium") return "Premium Membership";
    return planId;
  }, [planId]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-card to-background">
      {/* Header */}
      <header className="border-b border-border bg-card/50 backdrop-blur-lg sticky top-0 z-50">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <button
            type="button"
            className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
            onClick={() => navigate("/")}
          >
            <div className="w-10 h-10 rounded-full bg-gradient-to-r from-primary to-secondary flex items-center justify-center">
              <Dumbbell className="w-5 h-5 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-xl font-bold bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-transparent">
                AI Fitness Coach
              </h1>
              <p className="text-sm text-muted-foreground">
                Membership Details {selectedPlanTitle ? ` - ${selectedPlanTitle}` : ""}
              </p>
            </div>
          </button>
        </div>
      </header>

      {/* Content */}
      <section className="container mx-auto px-4 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Trainer Info */}
          <Card className="p-6 bg-card/50 border-border">
            <h2 className="text-2xl font-bold mb-4">Trainer Contact Info</h2>
            <div className="space-y-5">
              {trainers.map((t) => (
                <div key={t.name} className="p-4 rounded-lg border border-border/60">
                  <div className="text-lg font-semibold">{t.name}</div>
                  <p className="text-sm text-muted-foreground mb-3">{t.bio}</p>
                  <div className="flex items-center gap-3">
                    <a
                      href={t.instagram}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sm underline"
                    >
                      <Instagram className="w-4 h-4" /> Instagram
                    </a>
                    <a
                      href={t.linkedin}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sm underline"
                    >
                      <Linkedin className="w-4 h-4" /> LinkedIn
                    </a>
                    <Button asChild size="sm" variant="outline">
                      <a href={t.instagram} target="_blank" rel="noopener noreferrer">
                        Contact Trainer
                      </a>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          {/* Advanced Gym Locator */}
          <Card className="p-6 bg-card/50 border-border">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold">Find Local Gyms</h2>
              <Button
                onClick={() => navigate("/gym-locator")}
                variant="outline"
                size="sm"
                className="gap-2"
              >
                <MapPin className="w-4 h-4" />
                Full Map View
              </Button>
            </div>

            {geoNotice && (
              <p className="text-xs text-muted-foreground mb-3">{geoNotice}</p>
            )}

            <div className="h-96 w-full rounded-md border border-border overflow-hidden">
              {!apiKey ? (
                <div className="h-full w-full flex flex-col items-center justify-center text-center p-6">
                  <MapPin className="w-8 h-8 mb-2" />
                  <p className="text-sm text-muted-foreground mb-4">
                    Discover nearby fitness facilities with ratings and reviews.
                  </p>
                  <Button
                    onClick={() => navigate("/gym-locator")}
                    className="gap-2"
                  >
                    <MapPin className="w-4 h-4" />
                    Open Gym Locator
                  </Button>
                </div>
              ) : !position ? (
                <div className="h-full w-full flex items-center justify-center text-sm text-muted-foreground gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Determining your location…
                </div>
              ) : (
                <MapWrapper>
                  <NearbyGymsMiniMap position={position} />
                </MapWrapper>
              )}
            </div>

            {apiKey && (
              <div className="mt-4 text-sm text-muted-foreground">
                Click markers for gym details, ratings, and reviews. Use the "Full Map View" for advanced search and filtering.
              </div>
            )}
          </Card>
        </div>
      </section>
    </div>
  );
};

export default MembershipDetails;
