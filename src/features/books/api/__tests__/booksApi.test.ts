import { describe, expect, it, vi, beforeEach } from "vitest";
import { apiClient } from "@/services/api/client";
import { mobileApi } from "@/services/api/mobileApi";
import { booksApi, HttpBooksRepository } from "../books.api";
import { BookGuidanceDetailDto } from "../books.dto";

vi.mock("@/services/api/client", () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

vi.mock("@/services/api/mobileApi", () => ({
  mobileApi: {
    getBooks: vi.fn(),
  },
}));

describe("booksApi and HttpBooksRepository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("booksApi.getBookById returns book detail on success", async () => {
    const mockDetail: BookGuidanceDetailDto = {
      bookId: "b-01",
      isbn: "9780134494166",
      title: "Clean Architecture",
      author: "Robert C. Martin",
      publisher: "Prentice Hall",
      publicationYear: 2017,
      category: "CNTT",
      description: "Desc",
      actions: ["VIEW_LOCATION"],
      bookItems: [],
    };
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockDetail });

    const result = await booksApi.getBookById("b-01");
    expect(apiClient.get).toHaveBeenCalledWith("/book-guidance/books/b-01");
    expect(result).toEqual(mockDetail);
  });

  it("booksApi.getBookById returns null on 404 status", async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce({ status: 404 });
    const result = await booksApi.getBookById("non-existent-id");
    expect(result).toBeNull();
  });

  it("booksApi.getBookById rethrows non-404 errors", async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error("Network Error"));
    await expect(booksApi.getBookById("b-err")).rejects.toThrow("Network Error");
  });

  it("HttpBooksRepository.getById maps DTO to domain Book model", async () => {
    const mockDetail: BookGuidanceDetailDto = {
      bookId: "b-02",
      isbn: "9780134494166",
      title: "Clean Code",
      author: "Robert C. Martin",
      publisher: "Prentice Hall",
      publicationYear: 2008,
      category: "CNTT",
      description: "Good",
      actions: [],
      bookItems: [
        {
          id: "copy-1",
          barcode: "BC-001",
          status: "Available",
          location: {
            floorId: "f-1",
            floor: "Tầng 1",
            floorNumber: 1,
            aisleId: "a-1",
            aisle: "A",
            aisleName: "Dãy A",
            shelfId: "s-1",
            shelf: "Kệ A",
            shelfName: "Kệ A",
            shelfLevelId: "l-1",
            shelfLevel: 2,
          },
        },
      ],
    };
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockDetail });

    const repository = new HttpBooksRepository();
    const book = await repository.getById("b-02");

    expect(book).not.toBeNull();
    expect(book!.id).toBe("b-02");
    expect(book!.title).toBe("Clean Code");
    expect(book!.available).toBe(true);
    expect(book!.floor).toBe(1);
    expect(book!.shelf).toBe("Kệ A");
  });

  it("HttpBooksRepository.searchPage uses mobileApi.getBooks", async () => {
    vi.mocked(mobileApi.getBooks).mockResolvedValueOnce({
      items: [
        {
          bookId: "b-03",
          isbn: "978",
          title: "Kinh tế học",
          author: "Tác giả",
          categoryName: "Kinh tế",
          image: null,
          availableCopies: 2,
          floorName: "Tầng 1",
          shelfName: "Kệ KT",
          levelNumber: 1,
          endpointId: "ep-1",
          guidanceStatus: "CAN_GUIDE",
          canGuide: true,
        },
      ],
      page: 1,
      pageSize: 20,
      totalCount: 1,
      hasMore: false,
    });

    const repository = new HttpBooksRepository();
    const page = await repository.searchPage({ query: "Kinh te", category: "Kinh tế", page: 1, pageSize: 20 });

    expect(mobileApi.getBooks).toHaveBeenCalledWith({
      search: "Kinh te",
      categoryName: "Kinh tế",
      onlyGuideReady: undefined,
      page: 1,
      pageSize: 20,
    });
    expect(page.books).toHaveLength(1);
    expect(page.books[0].isbn).toBe("978");
    expect(page.books[0].canGuide).toBe(true);
  });
});
