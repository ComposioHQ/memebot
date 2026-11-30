import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ values: new Map<string, unknown>(), down: false, misconfigured: false, failure: "", options: [] as object[] }));

// An in-memory Upstash: fixed windows count per prefix and identifier, like the real limiter.
vi.mock("@upstash/redis", () => ({
  Redis: {
    fromEnv: () => {
      if (store.failure) throw new Error(store.failure);
      if (store.misconfigured) throw new Error("invalid URL");
      return {
        async set(key: string, value: unknown, options: { nx?: boolean; ex: number }) {
          if (store.down) throw new Error("redis is down");
          if (options.nx && store.values.has(key)) return null;
          store.values.set(key, value);
          return "OK";
        },
      };
    },
  },
}));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static fixedWindow = (tokens: number) => tokens;
    constructor(private config: { limiter: number; prefix: string; timeout: number }) {
      store.options.push(config);
    }
    async limit(id: string) {
      if (store.down) throw new Error("redis is down");
      const key = `${this.config.prefix}:${id}`;
      const count = ((store.values.get(key) as number) ?? 0) + 1;
      store.values.set(key, count);
      return { success: count <= this.config.limiter };
    }
  },
}));

import { checkMessage, takeMeme } from "../lib/limits";

const SAM = "+15551234567";
let nextId = 0;
const send = (sender = SAM, id = `message-${nextId++}`) => checkMessage(sender, id);
const times = async <T>(n: number, fn: () => Promise<T>) => {
  const results: T[] = [];
  for (let i = 0; i < n; i++) results.push(await fn());
  return results;
};

beforeEach(() => {
  vi.unstubAllEnvs();
  store.values.clear();
  store.options.length = 0;
  store.down = false;
  store.misconfigured = false;
  store.failure = "";
  vi.stubEnv("KV_REST_API_URL", "https://redis.example");
  vi.stubEnv("KV_REST_API_TOKEN", "token");
  vi.spyOn(console, "error").mockReset().mockImplementation(() => {});
});

describe("takeMeme", () => {
  it("allows 10 memes per person per day", async () => {
    await times(10, () => takeMeme(SAM));
    await expect(takeMeme(SAM)).rejects.toThrow(/tomorrow/);
    await expect(takeMeme("+15550000000")).resolves.toBeUndefined();
  });

  it("allows 500 memes per day for everyone combined", async () => {
    for (let person = 0; person < 50; person++) await times(10, () => takeMeme(`person-${person}`));
    await expect(takeMeme("one-more")).rejects.toThrow(/out of memes for today/i);
  });

  it("does not spend the shared budget once a person is over their own limit", async () => {
    await times(60, () => takeMeme(SAM).catch(() => {}));
    vi.stubEnv("MAX_MEMES_PER_DAY", "11");
    await expect(takeMeme("someone-else")).resolves.toBeUndefined();
  });

  it("refuses to make memes when the store is down, and never lets the limiter time out into allowing one", async () => {
    await takeMeme(SAM);
    expect(store.options).not.toHaveLength(0);
    for (const options of store.options) expect(options).toMatchObject({ timeout: 0 });
    store.down = true;
    await expect(takeMeme(SAM)).rejects.toThrow();
  });

  it("has no limits without a store", async () => {
    vi.stubEnv("KV_REST_API_URL", "");
    vi.stubEnv("KV_REST_API_TOKEN", "");
    await times(20, () => takeMeme(SAM));
    expect(store.values.size).toBe(0);
  });

  it("reads overrides from the environment", async () => {
    vi.stubEnv("MAX_MEMES_PER_PERSON_PER_DAY", "1");
    await takeMeme(SAM);
    await expect(takeMeme(SAM)).rejects.toThrow(/tomorrow/);

    store.values.clear();
    vi.stubEnv("MAX_MEMES_PER_PERSON_PER_DAY", "");
    await times(10, () => takeMeme(SAM));
    await expect(takeMeme(SAM)).rejects.toThrow(/tomorrow/);
  });

  it.each(["0", " 0 "])("can pause all memes with a limit of %j", async (zero) => {
    vi.stubEnv("MAX_MEMES_PER_DAY", zero);
    await expect(takeMeme(SAM)).rejects.toThrow(/out of memes for today/i);
  });

  it.each(["lots", "-1", "1.5"])("makes no memes when a limit is set to %j", async (invalid) => {
    vi.stubEnv("MAX_MEMES_PER_DAY", invalid);
    await expect(takeMeme(SAM)).rejects.toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.anything(), expect.stringContaining("MAX_MEMES_PER_DAY"));
  });

  it.each(["KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_TOKEN"])("is not unlimited when only %s is set", async (name) => {
    vi.stubEnv("KV_REST_API_URL", "");
    vi.stubEnv("KV_REST_API_TOKEN", "");
    vi.stubEnv(name, "token");
    store.down = true;
    await expect(takeMeme(SAM)).rejects.toThrow();
  });

  it("never shows the model a store error, which can contain the sender's number", async () => {
    store.down = true;
    const error: Error = await takeMeme(SAM).then(() => expect.unreachable(), (e) => e);
    expect(error.message).not.toContain("redis");
    expect(error.message).toMatch(/can't make memes right now/);
  });
});

describe("checkMessage", () => {
  it("drops a burst of more than 5 messages a minute, per person", async () => {
    expect(await times(6, () => send())).toEqual(["allow", "allow", "allow", "allow", "allow", "drop"]);
    expect(await send("+15550000000")).toBe("allow");
  });

  it("notifies once after 50 messages in a day, then goes quiet", async () => {
    vi.stubEnv("MAX_MESSAGES_PER_PERSON_PER_MINUTE", "1000");
    expect(await times(50, () => send())).toEqual(Array(50).fill("allow"));
    expect(await times(3, () => send())).toEqual(["notify", "drop", "drop"]);
  });

  it("handles a redelivered message once, even when both deliveries arrive together", async () => {
    vi.stubEnv("MAX_MESSAGES_PER_PERSON_PER_MINUTE", "2");
    const verdicts = await Promise.all([send(SAM, "a"), send(SAM, "a"), send(SAM, "a")]);
    expect(verdicts.sort()).toEqual(["allow", "drop", "drop"]);
    expect(await send(SAM, "b")).toBe("allow");
  });

  it("drops messages when the store is down", async () => {
    store.down = true;
    expect(await send()).toBe("drop");
  });

  it("drops messages when the store is misconfigured", async () => {
    store.misconfigured = true;
    expect(await send()).toBe("drop");
  });

  it("has no limits without a store", async () => {
    vi.stubEnv("KV_REST_API_URL", "");
    vi.stubEnv("KV_REST_API_TOKEN", "");
    expect(new Set(await times(80, () => send()))).toEqual(new Set(["allow"]));
  });
});

describe("logging", () => {
  it.each([
    ["the sender's number in a failed command", 'ERR max requests limit exceeded, command was: ["evalsha","memebot:memes:+15551234567"]', "ERR max requests limit exceeded"],
    ["the password in a rejected store URL", 'Expected URL to start with https. Received: "rediss://default:hunter2@redis.example". ', "Expected URL to start with https."],
  ])("leaves out %s", async (_, message, logged) => {
    store.failure = message;
    await takeMeme(SAM).catch(() => {});
    await send();
    expect(vi.mocked(console.error).mock.calls.map((call) => call[1])).toEqual([logged, logged]);
  });
});
