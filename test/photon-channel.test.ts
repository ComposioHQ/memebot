import { beforeEach, describe, expect, it, vi } from "vitest";

const allowMessage = vi.hoisted(() => vi.fn());
vi.mock("../lib/limits", () => ({ allowMessage }));

import { onMessage } from "../agent/channels/photon";

type InboundMessage = Parameters<typeof onMessage>[1];

const messageFrom = (author: object) => ({ author }) as InboundMessage;
const inThread = (isDM: boolean) => ({ thread: { isDM } }) as Parameters<typeof onMessage>[0];
const ctx = inThread(true);

beforeEach(() => {
  allowMessage.mockResolvedValue(true);
});

describe("photon channel onMessage", () => {
  it("ignores messages from bots", async () => {
    expect(await onMessage(ctx, messageFrom({ isBot: true }))).toBeNull();
  });

  it("ignores group chats", async () => {
    expect(await onMessage(inThread(false), messageFrom({ isBot: false, userId: "+15551234567" }))).toBeNull();
  });

  it("accepts messages from people", async () => {
    const result = await onMessage(ctx, messageFrom({ isBot: false, userId: "+15551234567", fullName: "Sam" }));
    expect(result?.auth?.subject).toBe("+15551234567");
  });

  it("drops messages over the limits", async () => {
    allowMessage.mockResolvedValue(false);
    expect(await onMessage(ctx, messageFrom({ isBot: false, userId: "+15551234567" }))).toBeNull();
    expect(allowMessage).toHaveBeenCalledWith("+15551234567");
  });
});
