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
  return Boolean(
    value &&
    typeof value === "object" &&
    typeof (value as VoiceBookResult).bookId === "string" &&
    typeof (value as VoiceBookResult).title === "string" &&
    typeof (value as VoiceBookResult).author === "string" &&
    typeof (value as VoiceBookResult).canGuide === "boolean",
  );
}

function isLocation(value: unknown): value is VoiceLocationResult {
  return Boolean(
    value &&
    typeof value === "object" &&
    typeof (value as VoiceLocationResult).endpointId === "string" &&
    typeof (value as VoiceLocationResult).name === "string" &&
    typeof (value as VoiceLocationResult).canGuide === "boolean",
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
