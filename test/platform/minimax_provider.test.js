/**
 * MiniMax multimodal provider request-shape tests.
 */

import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  minimaxiTextToImage,
  minimaxiImageToImage,
  minimaxiTextToVideo,
  minimaxiImageToVideo,
  minimaxiQueryVideoGeneration,
  minimaxiRetrieveFile,
  minimaxiTextToSpeech,
} from "../../src/platform/services/multimodal/providers/minimaxi.ts";

describe("MiniMax multimodal provider", () => {
  let originalFetch;
  let calls;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    calls = [];
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function mockJsonResponse(body) {
    globalThis.fetch = async (url, options) => {
      calls.push({
        url: String(url),
        options,
        body: options?.body ? JSON.parse(options.body) : null,
      });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
  }

  it("uses /image_generation for text-to-image", async () => {
    mockJsonResponse({ data: { image_urls: ["https://cdn.example/image.png"] } });

    const result = await minimaxiTextToImage({
      prompt: "a cat",
      model: "image-01",
      apiKey: "key",
      baseURL: "https://api.minimaxi.com/v1",
    });

    expect(result.imageUrl).toBe("https://cdn.example/image.png");
    expect(calls[0].url).toBe("https://api.minimaxi.com/v1/image_generation");
    expect(calls[0].body.model).toBe("image-01");
    expect(calls[0].body.prompt).toBe("a cat");
  });

  it("uses subject_reference for image-to-image", async () => {
    mockJsonResponse({ data: { image_urls: ["https://cdn.example/edited.png"] } });

    await minimaxiImageToImage({
      prompt: "make it cinematic",
      image: "https://cdn.example/input.png",
      apiKey: "key",
    });

    expect(calls[0].url).toBe("https://api.minimaxi.com/v1/image_generation");
    expect(calls[0].body.subject_reference[0].image_url).toBe("https://cdn.example/input.png");
  });

  it("creates text-to-video and image-to-video tasks", async () => {
    mockJsonResponse({ task_id: "task-1", status: "processing" });

    const textResult = await minimaxiTextToVideo({
      prompt: "running dog",
      apiKey: "key",
    });
    const imageResult = await minimaxiImageToVideo({
      prompt: "clouds move",
      image: "https://cdn.example/frame.jpg",
      apiKey: "key",
    });

    expect(textResult.taskId).toBe("task-1");
    expect(imageResult.taskId).toBe("task-1");
    expect(calls[0].url).toBe("https://api.minimaxi.com/v1/video_generation");
    expect(calls[1].body.first_frame_image).toBe("https://cdn.example/frame.jpg");
  });

  it("queries video tasks and retrieves generated files with query params", async () => {
    mockJsonResponse({ status: "success", file_id: "file-1" });

    await minimaxiQueryVideoGeneration({ taskId: "task-1", apiKey: "key" });
    await minimaxiRetrieveFile({ fileId: "file-1", apiKey: "key" });

    expect(calls[0].url).toBe("https://api.minimaxi.com/v1/query/video_generation?task_id=task-1");
    expect(calls[1].url).toBe("https://api.minimaxi.com/v1/files/retrieve?file_id=file-1");
  });

  it("parses t2a_v2 hex audio", async () => {
    mockJsonResponse({ data: { audio: "ff00" }, extra_info: { audio_length: 1234 } });

    const result = await minimaxiTextToSpeech({
      text: "hello",
      apiKey: "key",
      outputFormat: "mp3",
    });

    expect(calls[0].url).toBe("https://api.minimaxi.com/v1/t2a_v2");
    expect(calls[0].body.voice_setting.voice_id).toBe("female-shaonv");
    expect(calls[0].body.audio_setting.format).toBe("mp3");
    expect(result.audioHex).toBe("ff00");
    expect(result.duration).toBe(1234);
  });
});
