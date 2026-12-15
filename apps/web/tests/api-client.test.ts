import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiFetch } from "../src/lib/api-client";

describe("apiFetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses unified ErrorResponse into ApiClientError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: "VENUE_NOT_CONFIGURED",
            message: "Choyxona sozlamalari topilmadi.",
            details: null,
          }),
          {
            status: 404,
            headers: {
              "Content-Type": "application/json",
              "X-Request-ID": "req-1",
            },
          },
        ),
      ),
    );

    await expect(apiFetch("/venue")).rejects.toMatchObject({
      name: "ApiClientError",
      status: 404,
      code: "VENUE_NOT_CONFIGURED",
      requestId: "req-1",
    } satisfies Partial<ApiClientError>);
  });
});
