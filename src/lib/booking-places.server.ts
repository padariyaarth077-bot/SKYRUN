type PhotonProperties = {
  name?: string;
  housenumber?: string;
  street?: string;
  city?: string;
  district?: string;
  county?: string;
  state?: string;
  postcode?: string;
};

export type BookingPlace = { title: string; address: string; value: string };

const previewProvider = "https://photon.komoot.io/api/";
const airportSearches = new Map([
  ["ord", "O'Hare International Airport"],
  ["mdw", "Chicago Midway International Airport"],
]);

export function photonPlaces(payload: { features?: Array<{ properties?: PhotonProperties }> }) {
  const places = new Map<string, BookingPlace>();
  for (const { properties } of payload.features ?? []) {
    if (!properties) continue;
    const { name, housenumber, street, city, district, county, state, postcode } = properties;
    const streetAddress = [housenumber, street].filter(Boolean).join(" ");
    const title = name || streetAddress || city;
    if (!title) continue;
    const locality = city || district || county;
    const region = [state, postcode].filter(Boolean).join(" ");
    const address = [streetAddress, locality, region]
      .filter((part) => part && part !== title)
      .join(", ");
    const value = [title, address].filter(Boolean).join(", ");
    places.set(value.toLowerCase(), { title, address, value });
  }
  return [...places.values()].slice(0, 6);
}

function placeResponse(places: BookingPlace[], status = 200) {
  return Response.json({ places }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function bookingPlaceSuggestions(request: Request) {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }

  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return placeResponse([], 403);
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) {
    return placeResponse([], 415);
  }

  const body: unknown = await request.json().catch(() => null);
  const raw = body && typeof body === "object" && "query" in body ? body.query : null;
  const query = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (query.length < 3 || query.length > 160) return placeResponse([], 400);

  // Use the public Photon demo for occasional local previews. Hosted traffic uses its configured instance.
  const provider =
    process.env["SKYRUN_PHOTON_SEARCH_URL"] || (import.meta.env.DEV ? previewProvider : "");
  if (!provider) return placeResponse([], 503);

  try {
    const url = new URL(provider);
    url.searchParams.set("q", airportSearches.get(query.toLowerCase()) ?? query);
    url.searchParams.set("lat", "41.8781");
    url.searchParams.set("lon", "-87.6298");
    url.searchParams.set("zoom", "11");
    url.searchParams.set("countrycode", "US");
    url.searchParams.set("limit", "9");

    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return placeResponse([], 503);
    return placeResponse(photonPlaces(await response.json()));
  } catch {
    return placeResponse([], 503);
  }
}
