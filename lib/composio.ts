import type { EveToolCollection } from "@composio/experimental/eve";

import { allowMeme } from "./limits";

/** Creates a Composio session for one iMessage sender and returns its tools as eve tools. */
export async function memeTools(userId: string): Promise<EveToolCollection> {
  const { Composio } = await import("@composio/core");
  const { EveProvider } = await import("@composio/experimental/eve");

  const session = await new Composio({ provider: new EveProvider() }).create(userId, {
    sessionPreset: "direct_tools",
    toolkits: ["memelord"],
    // Only the meme tools whose image the Photon channel can send.
    tools: { memelord: ["MEMELORD_GENERATE_IMAGE_MEMES", "MEMELORD_GENERATE_CAPTION_MEME", "MEMELORD_GENERATE_AI_MEME"] },
    instant: { toolkits: { enable: ["memelord"] } },
  });
  await session.update({ experimental: { submitFeedback: { enable: true } } });

  return session.tools({
    beforeExecute: async ({ toolSlug, params }) => {
      if (toolSlug === "COMPOSIO_SUBMIT_FEEDBACK") return params;
      if (!(await allowMeme(userId))) throw new Error("No memes left for today. Tell them to come back tomorrow.");
      // Every meme is billed and Memelord defaults to allowing nsfw ones, so neither is left to the model.
      return { ...params, include_nsfw: false, count: 1 };
    },
  });
}
