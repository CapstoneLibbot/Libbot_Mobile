import { BookSearchScreen } from "@/features/books";
import { router } from "expo-router";
import React from "react";

export default function SearchRoute(): React.ReactElement {
  return (
    <BookSearchScreen
      onSelectBook={(bookId) => {
        router.push(`/(mobile)/books/${bookId}`);
      }}
      onStartGuidance={(endpointId, params) => {
        const searchParams = new URLSearchParams({ endpointId });
        if (params?.bookId) searchParams.set("bookId", params.bookId);
        if (params?.bookItemId) searchParams.set("bookItemId", params.bookItemId);
        if (params?.query) searchParams.set("query", params.query);
        router.push(`/(mobile)/guidance/map?${searchParams.toString()}` as any);
      }}
      onBackToIdle={() => {
        router.replace("/(mobile)/idle");
      }}
    />
  );
}
