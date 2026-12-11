import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlacesService } from "@/services/PlacesService";

type NearbyCallback = (
  results: google.maps.places.PlaceResult[] | null,
  status: google.maps.places.PlacesServiceStatus
) => void;

type TextCallback = (
  results: google.maps.places.PlaceResult[] | null,
  status: google.maps.places.PlacesServiceStatus
) => void;

type DetailsCallback = (
  place: google.maps.places.PlaceResult | null,
  status: google.maps.places.PlacesServiceStatus
) => void;

describe("PlacesService", () => {
  const originalGoogle = (globalThis as { google?: unknown }).google;
  const mockNearbySearch = vi.fn<(req: unknown, cb: NearbyCallback) => void>();
  const mockTextSearch = vi.fn<(req: unknown, cb: TextCallback) => void>();
  const mockGetDetails = vi.fn<(req: unknown, cb: DetailsCallback) => void>();

  function installGoogleMapsMock() {
    class MockLatLng {
      constructor(private readonly latVal: number, private readonly lngVal: number) {}
      lat() {
        return this.latVal;
      }
      lng() {
        return this.lngVal;
      }
    }

    class MockPlacesService {
      nearbySearch = mockNearbySearch;
      textSearch = mockTextSearch;
      getDetails = mockGetDetails;
    }

    Object.defineProperty(globalThis, "google", {
      value: {
        maps: {
          LatLng: MockLatLng,
          places: {
            PlacesService: MockPlacesService,
            PlacesServiceStatus: {
              OK: "OK",
              ZERO_RESULTS: "ZERO_RESULTS",
              REQUEST_DENIED: "REQUEST_DENIED",
              OVER_QUERY_LIMIT: "OVER_QUERY_LIMIT",
            },
          },
        },
      },
      configurable: true,
      writable: true,
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    installGoogleMapsMock();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalGoogle === undefined) {
      delete (globalThis as { google?: unknown }).google;
    } else {
      Object.defineProperty(globalThis, "google", {
        value: originalGoogle,
        configurable: true,
        writable: true,
      });
    }
  });

  it("throws when searchNearbyGyms is called before initialize(map)", async () => {
    const freshService = new PlacesService();
    await expect(freshService.searchNearbyGyms({ lat: 19.07, lng: 72.87 })).rejects.toThrow(
      "PlacesService not initialized"
    );
  });

  it("transforms valid OK places results into normalized Gym objects", async () => {
    const service = new PlacesService();
    service.initialize({} as google.maps.Map);

    mockNearbySearch.mockImplementation((_req, cb) => {
      cb(
        [
          {
            place_id: "gym-1",
            name: "Iron Temple Gym",
            vicinity: "123 Fit Ave",
            geometry: {
              location: new google.maps.LatLng(19.076, 72.8777),
            },
            rating: 4.7,
            user_ratings_total: 210,
            opening_hours: { open_now: true },
            photos: [
              {
                getUrl: () => "https://example.com/gym1.jpg",
              } as unknown as google.maps.places.PlacePhoto,
            ],
          } as unknown as google.maps.places.PlaceResult,
        ],
        google.maps.places.PlacesServiceStatus.OK
      );
    });

    const gyms = await service.searchNearbyGyms({ lat: 19.076, lng: 72.8777 }, 3000);
    expect(gyms).toEqual([
      {
        id: "gym-1",
        placeId: "gym-1",
        name: "Iron Temple Gym",
        address: "123 Fit Ave",
        location: { lat: 19.076, lng: 72.8777 },
        rating: 4.7,
        reviewCount: 210,
        priceLevel: undefined,
        openNow: true,
        photos: ["https://example.com/gym1.jpg"],
        website: undefined,
        phoneNumber: undefined,
      },
    ]);
  });

  it("returns an empty array on ZERO_RESULTS when fallback keyword searches also find nothing", async () => {
    const service = new PlacesService();
    service.initialize({} as google.maps.Map);

    mockNearbySearch.mockImplementation((_req, cb) => {
      cb([], google.maps.places.PlacesServiceStatus.ZERO_RESULTS);
    });
    mockTextSearch.mockImplementation((_req, cb) => {
      cb([], google.maps.places.PlacesServiceStatus.ZERO_RESULTS);
    });

    const gyms = await service.searchNearbyGyms({ lat: 19.076, lng: 72.8777 });
    expect(gyms).toEqual([]);
    expect(mockTextSearch).toHaveBeenCalledTimes(5);
  });

  it("rejects with clear errors on REQUEST_DENIED and OVER_QUERY_LIMIT", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const service = new PlacesService();
    service.initialize({} as google.maps.Map);

    mockNearbySearch.mockImplementationOnce((_req, cb) => {
      cb(null, google.maps.places.PlacesServiceStatus.REQUEST_DENIED);
    });
    await expect(service.searchNearbyGyms({ lat: 19.076, lng: 72.8777 })).rejects.toThrow(
      "Places search failed: REQUEST_DENIED"
    );

    mockNearbySearch.mockImplementationOnce((_req, cb) => {
      cb(null, google.maps.places.PlacesServiceStatus.OVER_QUERY_LIMIT);
    });
    await expect(service.searchNearbyGyms({ lat: 19.076, lng: 72.8777 })).rejects.toThrow(
      "Places search failed: OVER_QUERY_LIMIT"
    );

    expect(errorSpy).toHaveBeenCalled();
  });

  it("fetches gym details on OK, rejects on failure, and builds review URLs", async () => {
    const service = new PlacesService();
    service.initialize({} as google.maps.Map);

    mockGetDetails.mockImplementationOnce((_req, cb) => {
      cb(
        {
          place_id: "ChIJabc123",
          name: "Peak Studio",
          formatted_address: "45 Wellness Rd",
          geometry: { location: new google.maps.LatLng(19.1, 72.9) },
          rating: 4.9,
          user_ratings_total: 88,
          reviews: [{ author_name: "Alex", rating: 5, text: "Great racks!", time: 1700000000 }],
          opening_hours: { weekday_text: ["Monday: 6:00 AM - 10:00 PM"] },
        } as unknown as google.maps.places.PlaceResult,
        google.maps.places.PlacesServiceStatus.OK
      );
    });

    const details = await service.getGymDetails("ChIJabc123");
    expect(details.address).toBe("45 Wellness Rd");
    expect(details.reviews).toHaveLength(1);
    expect(details.openingHours).toEqual(["Monday: 6:00 AM - 10:00 PM"]);

    mockGetDetails.mockImplementationOnce((_req, cb) => {
      cb(null, google.maps.places.PlacesServiceStatus.REQUEST_DENIED);
    });
    await expect(service.getGymDetails("ChIJabc123")).rejects.toThrow(
      "Place details request failed: REQUEST_DENIED"
    );

    expect(service.getReviewsUrl("ChIJabc123")).toBe(
      "https://www.google.com/maps/place/?q=place_id:ChIJabc123"
    );
  });
});
