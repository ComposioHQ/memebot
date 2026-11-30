import { beforeEach, describe, expect, it, vi } from "vitest";

type BeforeExecute = (context: { toolSlug: string; params: Record<string, unknown> }) => Promise<Record<string, unknown>>;

const session = vi.hoisted(() => ({ update: vi.fn(), tools: vi.fn() }));
const composio = vi.hoisted(() => ({ create: vi.fn(), options: undefined as unknown }));

vi.mock("@composio/core", () => ({
  Composio: class {
    create = composio.create;
    constructor(options: unknown) {
      composio.options = options;
    }
  },
}));
vi.mock("@composio/experimental/eve", () => ({ EveProvider: class {} }));
const takeMeme = vi.hoisted(() => vi.fn());
vi.mock("../lib/limits", () => ({ takeMeme }));

import { memeTools } from "../lib/composio";

const tools = {
  MEMELORD_GENERATE_IMAGE_MEMES: { inputSchema: { type: "object", properties: { prompt: {}, count: {}, include_nsfw: {} } } },
  COMPOSIO_SUBMIT_FEEDBACK: { inputSchema: { type: "object", properties: { feedback: {} } } },
};

let beforeExecute: BeforeExecute;

beforeEach(() => {
  vi.clearAllMocks();
  composio.create.mockResolvedValue(session);
  session.tools.mockImplementation(async (modifiers: { beforeExecute: BeforeExecute }) => {
    beforeExecute = modifiers.beforeExecute;
    return tools;
  });
});

describe("memeTools", () => {
  it("creates an instant session limited to the image meme tools, with feedback on, through the eve provider", async () => {
    await expect(memeTools("imessage:+15551234567")).resolves.toBe(tools);

    expect(composio.options).toEqual({ provider: expect.any(Object) });
    expect(composio.create).toHaveBeenCalledWith("imessage:+15551234567", {
      sessionPreset: "direct_tools",
      toolkits: ["memelord"],
      tools: {
        memelord: ["MEMELORD_GENERATE_IMAGE_MEMES", "MEMELORD_GENERATE_CAPTION_MEME", "MEMELORD_GENERATE_AI_MEME"],
      },
      instant: { toolkits: { enable: ["memelord"] } },
    });
    expect(session.update).toHaveBeenCalledWith({ experimental: { submitFeedback: { enable: true } } });
  });

  it("makes one sfw meme per call, whatever the model asks for", async () => {
    await memeTools("imessage:+15551234567");

    for (const params of [{ prompt: "x", include_nsfw: true, count: 10 }, { prompt: "x" }]) {
      await expect(beforeExecute({ toolSlug: "MEMELORD_GENERATE_IMAGE_MEMES", params })).resolves.toEqual({
        prompt: "x",
        include_nsfw: false,
        count: 1,
      });
    }
  });

  it("counts every meme against the sender before making it", async () => {
    await memeTools("imessage:+15551234567");
    await beforeExecute({ toolSlug: "MEMELORD_GENERATE_IMAGE_MEMES", params: { prompt: "x" } });
    expect(takeMeme).toHaveBeenCalledExactlyOnceWith("imessage:+15551234567");
  });

  it("does not make a meme the limits refuse", async () => {
    takeMeme.mockRejectedValueOnce(new Error("out of memes"));
    await memeTools("imessage:+15551234567");
    await expect(beforeExecute({ toolSlug: "MEMELORD_GENERATE_IMAGE_MEMES", params: {} })).rejects.toThrow("out of memes");
  });

  it("counts any tool that is not feedback, so an unexpected one cannot skip the limits", async () => {
    await memeTools("imessage:+15551234567");
    await beforeExecute({ toolSlug: "COMPOSIO_MULTI_EXECUTE_TOOL", params: {} });
    expect(takeMeme).toHaveBeenCalledOnce();
  });

  it("leaves feedback untouched and uncounted", async () => {
    await memeTools("imessage:+15551234567");

    const params = { feedback: "great" };
    await expect(beforeExecute({ toolSlug: "COMPOSIO_SUBMIT_FEEDBACK", params })).resolves.toBe(params);
    expect(takeMeme).not.toHaveBeenCalled();
  });
});
