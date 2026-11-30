import { call } from "eve/events";
import {
  defaultPhotonAuth,
  photonIMessageChannel,
  type PhotonInboundMessageContext,
  type PhotonInboundResult,
} from "eve/channels/photon";

import { checkMessage } from "../../lib/limits";
import { downloadMeme, memeImageMessage, memeImageUrl } from "../../lib/meme-image";

type InboundMessage = Parameters<typeof defaultPhotonAuth>[0];

export async function onMessage(
  ctx: PhotonInboundMessageContext,
  message: InboundMessage & { id: string },
): Promise<PhotonInboundResult> {
  if (message.author.isBot || !ctx.thread.isDM) return null;

  const verdict = await checkMessage(message.author.userId, message.id);
  if (verdict === "allow") return { auth: defaultPhotonAuth(message) };
  if (verdict === "notify") {
    await ctx.thread
      .post("You've hit today's message limit. Come back tomorrow for more memes!")
      .catch((error: unknown) => console.error("Could not send the limit notice", error));
  }
  return null;
}

export default photonIMessageChannel({
  async credentials() {
    const projectId = process.env.IMESSAGE_PROJECT_ID;
    const projectSecret = process.env.IMESSAGE_PROJECT_SECRET;
    if (!projectId || !projectSecret) throw new Error("Photon project credentials are required.");
    return { projectId, projectSecret };
  },
  webhookSecret: process.env.IMESSAGE_WEBHOOK_SECRET,
  onMessage,
  events: {
    // Eve replies are text only, so the meme image is posted when its Memelord call settles.
    async "call.settled"(event, ctx) {
      if (!ctx.channel.thread) return;
      try {
        const url = memeImageUrl(call(ctx.view, event.data.callId));
        if (!url) return;
        await ctx.channel.thread.post(memeImageMessage(await downloadMeme(url)));
      } catch (error) {
        console.error("Could not send the meme image", error);
        // Best effort: a failing apology must never throw out of the handler.
        await ctx.channel.thread
          .post({ markdown: "I made a meme but couldn't send it. Try again?" })
          .catch((apologyError: unknown) => console.error("Could not send the apology", apologyError));
      }
    },
  },
});
