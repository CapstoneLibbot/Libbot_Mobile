import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { getCatalogRepository } from "@/core/composition";
import { queryKeys } from "@/core/state";
import { mobileApi } from "@/services/api/mobileApi";
import { Book, BookSearchFilter, BookSearchPage } from "../types/book.types";

const DEFAULT_PAGE_SIZE = 20;

export const useBookSearch = (filter?: BookSearchFilter) => {
  return useQuery<Book[], Error>({
    queryKey: queryKeys.catalog.search(filter),
    queryFn: () => getCatalogRepository().search(filter),
  });
};

export const useInfiniteBookSearch = (
  filter?: BookSearchFilter,
  pageSize = DEFAULT_PAGE_SIZE,
) => {
  return useInfiniteQuery<BookSearchPage, Error>({
    queryKey: [...queryKeys.catalog.search(filter), "infinite", pageSize],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await mobileApi.getBooks({
        search: filter?.query,
        categoryName: filter?.category,
        onlyGuideReady: filter?.onlyGuideReady,
        page: Number(pageParam),
        pageSize,
      });
      const books: Book[] = res.items.map((item) => ({
          id: item.bookId,
          title: item.title,
          author: item.author,
          isbn: item.isbn ?? "",
          category: item.categoryName ?? "",
          description: "",
          available: item.availableCopies > 0,
          shelf: item.shelfName ?? "",
          floor: 0,
          floorName: item.floorName,
          coverUrl: item.image ?? undefined,
          availableCopies: item.availableCopies,
          shelfSlot:
            item.levelNumber != null ? `Ngăn ${item.levelNumber}` : undefined,
          guidanceStatus: item.guidanceStatus,
          canGuide: item.canGuide,
          endpoint: item.endpointId
            ? {
                id: item.endpointId,
                endpointId: item.endpointId,
                mapId: "",
                name: item.shelfName ?? item.title,
                x: 0,
                y: 0,
                positionX: 0,
                positionY: 0,
                theta: 0,
              }
            : null,
        }));
      const totalPages = Math.max(1, Math.ceil(res.totalCount / res.pageSize));
      return {
        books,
        page: res.page,
        pageSize: res.pageSize,
        totalCount: res.totalCount,
        totalPages: res.hasMore ? Math.max(totalPages, res.page + 1) : res.page,
      };
    },
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
  });
};
