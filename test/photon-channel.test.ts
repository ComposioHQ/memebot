import { beforeEach, describe, expect, it, vi } from "vitest";

const checkMessage = vi.hoisted(() => vi.fn());
vi.mock("../lib/limits", () => ({ checkMessage }));

import { onMessage } from "../agent/channels/photon";

type Context = Parameters<typeof onMessage>[0];
type InboundMessage = Parameters<typeof onMessage>[1];

const post = vi.fn();
const inThread = (isDM: boolean) => ({ thread: { isDM, post } }) as unknown as Context;
const dm = inThread(true);
const from = (author: object) => ({ id: "message-1", author }) as InboundMessage;
const sam = from({ isBot: false, userId: "+15551234567", fullName: "Sam" });

beforeEach(() => {
  vi.resetAllMocks();
  checkMessage.mockResolvedValue("allow");
  post.mockResolvedValue(undefined);
});

describe("photon channel onMessage", () => {
  it("ignores messages from bots", async () => {
    expect(await onMessage(dm, from({ isBot: true }))).toBeNull();
    expect(checkMessage).not.toHaveBeenCalled();
  });

  it("ignores group chats", async () => {
    expect(await onMessage(inThread(false), sam)).toBeNull();
    expect(checkMessage).not.toHaveBeenCalled();
  });

  it("accepts messages from people", async () => {
    const result = await onMessage(dm, sam);
    expect(result?.auth?.subject).toBe("+15551234567");
    expect(checkMessage).toHaveBeenCalledWith("+15551234567", "message-1");
    expect(post).not.toHaveBeenCalled();
  });

  it("drops a message over the limits without replying", async () => {
    checkMessage.mockResolvedValue("drop");
    expect(await onMessage(dm, sam)).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("says so once when someone reaches their daily limit", async () => {
    checkMessage.mockResolvedValue("notify");
    expect(await onMessage(dm, sam)).toBeNull();
    expect(post).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/tomorrow/));
  });

  it("drops the message even if the limit notice cannot be sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    checkMessage.mockResolvedValue("notify");
    post.mockRejectedValue(new Error("photon is down"));
    expect(await onMessage(dm, sam)).toBeNull();
  });
});
