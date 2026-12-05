import type { EveToolCollection } from "@composio/experimental/eve";

import { allowMeme } from "./limits";

/** Creates a Composio session for one iMessage sender and returns its tools as eve tools. */
export async function memeTools(userId: string): Promise<EveToolCollection> {
  const { Composio } = await import("@composio/core");
  const { EveProvider } = await import("@composio/experimental/eve");

  const session = await new Composio({ provider: new EveProvider() }).create(userId, {
    sessionPreset: "direct_tools",
    toolkits: ["memelord", "exa"],
    tools: {
      // Only the meme tools whose image the Photon channel can send.
      memelord: ["MEMELORD_GENERATE_IMAGE_MEMES", "MEMELORD_GENERATE_CAPTION_MEME", "MEMELORD_GENERATE_AI_MEME"],
      // Web search, for memes about news or anything the model doesn't know.
      exa: ["EXA_SEARCH"],
    },
    instant: { toolkits: { enable: ["memelord", "exa"] } },
  });
  await session.update({ experimental: { submitFeedback: { enable: true } } });

  return session.tools({
    beforeExecute: async ({ toolSlug, params }) => {
      // Feedback and Exa searches are free on Instant, so only memes count toward the limits.
      if (!toolSlug.startsWith("MEMELORD_")) return params;
      if (!(await allowMeme(userId))) throw new Error("No memes left for today. Tell them to come back tomorrow.");
      // Every meme is billed, so the count is not left to the model.
      return { ...params, count: 1 };
    },
  });
}
