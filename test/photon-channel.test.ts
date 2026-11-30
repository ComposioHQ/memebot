import { describe, expect, it } from "vitest";
import { onMessage } from "../agent/channels/photon";

type InboundMessage = Parameters<typeof onMessage>[1];

const messageFrom = (author: object) => ({ author }) as InboundMessage;
const inThread = (isDM: boolean) => ({ thread: { isDM } }) as Parameters<typeof onMessage>[0];
const ctx = inThread(true);

describe("photon channel onMessage", () => {
  it("ignores messages from bots", () => {
    expect(onMessage(ctx, messageFrom({ isBot: true }))).toBeNull();
  });

  it("ignores group chats", () => {
    expect(onMessage(inThread(false), messageFrom({ isBot: false, userId: "+15551234567" }))).toBeNull();
  });

  it("accepts messages from people", () => {
    const result = onMessage(ctx, messageFrom({ isBot: false, userId: "+15551234567", fullName: "Sam" }));
    expect(result?.auth?.subject).toBe("+15551234567");
  });
});
