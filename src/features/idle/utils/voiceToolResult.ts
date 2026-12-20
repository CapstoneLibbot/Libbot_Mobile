import type {
  VoiceBookResult,
  VoiceLocationResult,
  VoiceNativeEvent,
} from "voice-audio";

export type VoiceToolResult =
  {
    kind: "books";
    query: string;
    totalMatches: number;
    books: VoiceBookResult[];
  }
  | {
      kind: "locations";
      query: string;
      totalMatches: number;
      locations: VoiceLocationResult[];
    };

function isBook(value: unknown): value is VoiceBookResult {
  if (!value || typeof value !== "object") return false;
  const v = value as VoiceBookResult;
  return (
    typeof v.bookId === "string" &&
    typeof v.title === "string" &&
    typeof v.author === "string" &&
    typeof v.canGuide === "boolean"
  );
}

function isLocation(value: unknown): value is VoiceLocationResult {
  if (!value || typeof value !== "object") return false;
  const v = value as VoiceLocationResult;
  return (
    typeof v.endpointId === "string" &&
    typeof v.name === "string" &&
    typeof v.canGuide === "boolean"
  );
}

/** Converts an untrusted native bridge event into display-safe card data. */
export function toVoiceToolResult(
  event: VoiceNativeEvent,
): VoiceToolResult | null {
  const totalMatches =
    typeof event.totalMatches === "number" && event.totalMatches >= 0
      ? event.totalMatches
      : 0;
  if (event.tool === "search_books") {
    return {
      kind: "books",
      query: typeof event.query === "string" ? event.query : "",
      totalMatches,
      books: Array.isArray(event.books) ? event.books.filter(isBook) : [],
    };
  }
  if (event.tool === "search_locations") {
    return {
      kind: "locations",
      query: typeof event.query === "string" ? event.query : "",
      totalMatches,
      locations: Array.isArray(event.locations) ? event.locations.filter(isLocation) : [],
    };
  }
  return null;
}
