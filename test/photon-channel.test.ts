import { beforeEach, describe, expect, it, vi } from "vitest";

const allowMessage = vi.hoisted(() => vi.fn());
vi.mock("../lib/limits", () => ({ allowMessage }));

import { onMessage } from "../agent/channels/photon";

type InboundMessage = Parameters<typeof onMessage>[1];

const messageFrom = (author: object) => ({ author }) as InboundMessage;
const inThread = (isDM: boolean) => ({ thread: { isDM } }) as Parameters<typeof onMessage>[0];
const ctx = inThread(true);

const log = vi.spyOn(console, "log").mockImplementation(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  allowMessage.mockResolvedValue(true);
});

describe("photon channel onMessage", () => {
  it("ignores messages from bots", async () => {
    expect(await onMessage(ctx, messageFrom({ isBot: true }))).toBeNull();
    expect(log).toHaveBeenCalledWith("Ignored a message: it came from a bot.");
  });

  it("ignores group chats", async () => {
    expect(await onMessage(inThread(false), messageFrom({ isBot: false, userId: "+15551234567" }))).toBeNull();
    expect(log).toHaveBeenCalledWith("Ignored a message: it came from a group chat.");
  });

  it("accepts messages from people", async () => {
    const result = await onMessage(ctx, messageFrom({ isBot: false, userId: "+15551234567", fullName: "Sam" }));
    expect(result?.auth?.subject).toBe("+15551234567");
    expect(log).not.toHaveBeenCalled();
  });

  it("drops messages over the limits", async () => {
    allowMessage.mockResolvedValue(false);
    expect(await onMessage(ctx, messageFrom({ isBot: false, userId: "+15551234567" }))).toBeNull();
    expect(allowMessage).toHaveBeenCalledWith("+15551234567");
    expect(log).toHaveBeenCalledWith("Ignored a message: the sender is over the usage limits.");
    expect(JSON.stringify(log.mock.calls)).not.toContain("5551234567");
  });
});
