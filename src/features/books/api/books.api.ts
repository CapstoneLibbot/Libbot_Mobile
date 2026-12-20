import { apiClient } from "@/services/api/client";
import { mobileApi, type MobileBookItem } from "@/services/api/mobileApi";
import {
  Book,
  BookSearchFilter,
  BookSearchPage,
  CatalogRepository,
} from "../types/book.types";
import { BookCategoryDto, BookGuidanceDetailDto } from "./books.dto";
import { mapBookDetailToBook, mapCategoriesDto } from "./books.mapper";

function mapMobileBookToBook(item: MobileBookItem): Book {
  return {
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
    shelfSlot: item.levelNumber != null ? `Ngăn ${item.levelNumber}` : undefined,
    guidanceStatus: item.guidanceStatus,
    canGuide: item.canGuide,
    endpoint: item.endpointId
      ? {
          endpointId: item.endpointId,
          mapId: "",
          name: item.shelfName ?? item.title,
          x: 0,
          y: 0,
          theta: 0,
        }
      : null,
  };
}

/**
 * Feature API client for book detail and categories.
 * Book search uses mobileApi.getBooks (/api/mobile/books).
 */
export const booksApi = {
  async getBookById(bookId: string): Promise<BookGuidanceDetailDto | null> {
    try {
      const response = await apiClient.get<BookGuidanceDetailDto>(
        `/book-guidance/books/${bookId}`,
      );
      return response.data;
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        (error as { status: number }).status === 404
      ) {
        return null;
      }
      throw error;
    }
  },

  async getCategories(): Promise<BookCategoryDto[]> {
    try {
      const response = await apiClient.get<
        BookCategoryDto[] | { data?: BookCategoryDto[] }
      >("/books/categories");
      if (Array.isArray(response.data)) {
        return response.data;
      }
      return Array.isArray(response.data?.data) ? response.data.data : [];
    } catch {
      return [];
    }
  },
};

export class HttpBooksRepository implements CatalogRepository {
  async search(filter?: BookSearchFilter): Promise<Book[]> {
    const page = await this.searchPage({ ...filter, page: 1, pageSize: 50 });
    return page.books;
  }

  async searchPage(
    filter?: BookSearchFilter & { page?: number; pageSize?: number },
  ): Promise<BookSearchPage> {
    const res = await mobileApi.getBooks({
      search: filter?.query,
      categoryName: filter?.category,
      onlyGuideReady: filter?.onlyGuideReady,
      page: filter?.page ?? 1,
      pageSize: filter?.pageSize ?? 20,
    });
    const totalPages = Math.max(1, Math.ceil(res.totalCount / res.pageSize));
    return {
      books: res.items.map(mapMobileBookToBook),
      page: res.page,
      pageSize: res.pageSize,
      totalCount: res.totalCount,
      totalPages: res.hasMore ? Math.max(totalPages, res.page + 1) : res.page,
    };
  }

  async getById(bookId: string): Promise<Book | null> {
    const detailDto = await booksApi.getBookById(bookId);
    if (!detailDto) return null;
    return mapBookDetailToBook(detailDto);
  }

  async getCategories(): Promise<string[]> {
    const categoriesDto = await booksApi.getCategories();
    return mapCategoriesDto(categoriesDto);
  }
}
