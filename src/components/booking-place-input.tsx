import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { MapPin } from "lucide-react";
import type { BookingPlace } from "@/lib/booking-places.server";

type PlaceResults = { query: string; places: BookingPlace[]; failed: boolean };

export function BookingPlaceInput({ name, label }: { name: "pickup" | "dropoff"; label: string }) {
  const id = useId();
  const listId = id + "-places";
  const input = useRef<HTMLInputElement>(null);
  const selected = useRef("");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceResults | null>(null);
  const [active, setActive] = useState(-1);
  const term = query.trim().replace(/\s+/g, " ");
  const searching = open && term.length >= 3 && term.length <= 160;
  const currentResults = results?.query === term ? results : null;
  const places = searching ? (currentResults?.places ?? []) : [];
  const expanded = places.length > 0;

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/booking/places", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: term }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Places unavailable");
        const payload = (await response.json()) as { places: BookingPlace[] };
        if (!controller.signal.aborted)
          setResults({ query: term, places: payload.places, failed: false });
      } catch {
        if (!controller.signal.aborted) setResults({ query: term, places: [], failed: true });
      }
    }, 330);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searching, term]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function choose(place: BookingPlace) {
    if (!input.current) return;
    selected.current = place.value;
    input.current.value = place.value;
    setQuery("");
    close();
  }

  function handleKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && searching) {
      event.preventDefault();
      close();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && expanded) {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) =>
        index === -1 && direction === -1
          ? places.length - 1
          : (index + direction + places.length) % places.length,
      );
    } else if (event.key === "Enter" && expanded) {
      const place = places[active];
      if (place) {
        event.preventDefault();
        choose(place);
      }
    }
  }

  return (
    <div
      className="booking-place-field form-span-two"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={input}
        name={name}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && active >= 0 ? listId + "-" + active : undefined}
        autoComplete="off"
        placeholder="Search address, airport, or place"
        maxLength={300}
        required
        onFocus={(event) => {
          const value = event.currentTarget.value;
          setQuery(value === selected.current ? "" : value);
          setOpen(true);
        }}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setResults(null);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={handleKeys}
      />
      {searching && (
        <div className="booking-place-popup">
          {expanded ? (
            <>
              <ul
                id={listId}
                className="booking-place-options"
                role="listbox"
                aria-label={label + " suggestions"}
              >
                {places.map((place, index) => (
                  <li
                    id={listId + "-" + index}
                    key={place.value}
                    role="option"
                    aria-selected={active === index}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => choose(place)}
                  >
                    <span className="booking-place-icon">
                      <MapPin aria-hidden="true" />
                    </span>
                    <span>
                      <strong>{place.title}</strong>
                      {place.address && <small>{place.address}</small>}
                    </span>
                  </li>
                ))}
              </ul>
              <a
                className="booking-place-credit"
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
              >
                © OpenStreetMap contributors
              </a>
            </>
          ) : (
            <p className="booking-place-message" role="status">
              {!currentResults
                ? "Finding places…"
                : currentResults.failed
                  ? "Suggestions unavailable. You can type the full address."
                  : "No matches. Try a different search or type the full address."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
