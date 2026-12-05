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
const allowMeme = vi.hoisted(() => vi.fn());
vi.mock("../lib/limits", () => ({ allowMeme }));

import { memeTools } from "../lib/composio";

const tools = {
  MEMELORD_GENERATE_IMAGE_MEMES: { inputSchema: { type: "object", properties: { prompt: {}, count: {}, include_nsfw: {} } } },
  COMPOSIO_SUBMIT_FEEDBACK: { inputSchema: { type: "object", properties: { feedback: {} } } },
};

let beforeExecute: BeforeExecute;

beforeEach(() => {
  vi.clearAllMocks();
  allowMeme.mockResolvedValue(true);
  composio.create.mockResolvedValue(session);
  session.tools.mockImplementation(async (modifiers: { beforeExecute: BeforeExecute }) => {
    beforeExecute = modifiers.beforeExecute;
    return tools;
  });
});

describe("memeTools", () => {
  it("creates an instant session limited to the image meme tools and exa search, with feedback on, through the eve provider", async () => {
    await expect(memeTools("imessage:+15551234567")).resolves.toBe(tools);

    expect(composio.options).toEqual({ provider: expect.any(Object) });
    expect(composio.create).toHaveBeenCalledWith("imessage:+15551234567", {
      sessionPreset: "direct_tools",
      toolkits: ["memelord", "exa"],
      tools: {
        memelord: ["MEMELORD_GENERATE_IMAGE_MEMES", "MEMELORD_GENERATE_CAPTION_MEME", "MEMELORD_GENERATE_AI_MEME"],
        exa: ["EXA_SEARCH"],
      },
      instant: { toolkits: { enable: ["memelord", "exa"] } },
    });
    expect(session.update).toHaveBeenCalledWith({ experimental: { submitFeedback: { enable: true } } });
  });

  it("makes one meme per call, whatever the model asks for", async () => {
    await memeTools("imessage:+15551234567");

    const params = { prompt: "x", include_nsfw: true, count: 10 };
    await expect(beforeExecute({ toolSlug: "MEMELORD_GENERATE_IMAGE_MEMES", params })).resolves.toEqual({
      prompt: "x",
      include_nsfw: true,
      count: 1,
    });
  });

  it("does not make a meme the limits refuse", async () => {
    allowMeme.mockResolvedValue(false);
    await memeTools("imessage:+15551234567");

    const meme = beforeExecute({ toolSlug: "MEMELORD_GENERATE_IMAGE_MEMES", params: { prompt: "x" } });
    await expect(meme).rejects.toThrow(/no memes left/i);
    expect(allowMeme).toHaveBeenCalledExactlyOnceWith("imessage:+15551234567");
  });

  it.each([
    ["COMPOSIO_SUBMIT_FEEDBACK", { feedback: "great" }],
    ["EXA_SEARCH", { query: "latest tech news" }],
  ])("leaves %s untouched and uncounted", async (toolSlug, params) => {
    await memeTools("imessage:+15551234567");

    await expect(beforeExecute({ toolSlug, params })).resolves.toBe(params);
    expect(allowMeme).not.toHaveBeenCalled();
  });
});
