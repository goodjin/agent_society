import { describe, it, expect } from "bun:test";
import { ContentRouter } from "../../src/platform/services/artifact/content_router.ts";

describe("ContentRouter video attachments", () => {
  it("routes supported video attachments as video_url content parts", async () => {
    const router = new ContentRouter({
      serviceRegistry: {
        getCapabilities: () => ({ input: ["text", "video"], output: ["text"] }),
      },
    });

    const result = await router.routeContent(
      {
        payload: {
          text: "Analyze this video",
          attachments: [
            { type: "video", artifactRef: "artifact:vid-1", filename: "demo.mp4" },
          ],
        },
      },
      "minimax-m3",
      {
        getBinaryBase64: async () => ({
          data: "dmilkG8=",
          mimeType: "video/mp4",
        }),
      }
    );

    expect(result.canProcess).toBe(true);
    expect(Array.isArray(result.processedContent)).toBe(true);
    expect(result.processedContent[0]).toEqual({
      type: "text",
      text: "Analyze this video",
    });
    expect(result.processedContent[1]).toEqual({
      type: "video_url",
      video_url: {
        url: "data:video/mp4;base64,dmilkG8=",
      },
    });
  });
});
