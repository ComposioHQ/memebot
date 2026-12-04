import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ counts: new Map<string, number>(), down: false }));

// An in-memory Upstash: fixed windows count per prefix and identifier, like the real limiter.
vi.mock("@upstash/redis", () => ({ Redis: { fromEnv: () => ({}) } }));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static fixedWindow = (tokens: number) => tokens;
    constructor(private config: { limiter: number; prefix: string; timeout: number }) {
      // The real limiter allows requests when the store is slow unless its timeout is off.
      if (config.timeout !== 0) throw new Error("timeout must be 0");
    }
    async limit(id: string) {
      if (store.down) throw new Error(`redis is down, command was: ${id}`);
      const key = `${this.config.prefix}:${id}`;
      const count = (store.counts.get(key) ?? 0) + 1;
      store.counts.set(key, count);
      return { success: count <= this.config.limiter };
    }
  },
}));

import { allowMeme, allowMessage } from "../lib/limits";

const SAM = "+15551234567";
const allowed = async (n: number, check: () => Promise<boolean>) => {
  let count = 0;
  for (let i = 0; i < n; i++) if (await check()) count++;
  return count;
};

beforeEach(() => {
  store.counts.clear();
  store.down = false;
  vi.stubEnv("KV_REST_API_URL", "https://redis.example");
  vi.spyOn(console, "error").mockReset().mockImplementation(() => {});
});

describe("allowMeme", () => {
  it("allows 10 a day per person", async () => {
    expect(await allowed(15, () => allowMeme(SAM))).toBe(10);
    expect(await allowMeme("+15550000000")).toBe(true);
  });

  it("allows 500 a day for everyone combined", async () => {
    let total = 0;
    for (let person = 0; person < 60; person++) total += await allowed(10, () => allowMeme(`person-${person}`));
    expect(total).toBe(500);
  });

  it("does not spend the shared limit on someone over their own", async () => {
    await allowed(600, () => allowMeme(SAM));
    expect(await allowMeme("someone-else")).toBe(true);
  });
});

describe("allowMessage", () => {
  it("allows 5 a minute per person", async () => {
    expect(await allowed(10, () => allowMessage(SAM))).toBe(5);
    expect(await allowMessage("+15550000000")).toBe(true);
  });

  it("allows 50 a day per person", async () => {
    let total = 0;
    for (let minute = 0; minute < 20; minute++) {
      store.counts.delete(`memebot:burst:${SAM}`);
      total += await allowed(5, () => allowMessage(SAM));
    }
    expect(total).toBe(50);
  });
});

describe("the store", () => {
  it("refuses when it is down, without logging the sender's number", async () => {
    store.down = true;
    expect(await allowMeme(SAM)).toBe(false);
    expect(await allowMessage(SAM)).toBe(false);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(SAM);
  });

  it("is optional: without one there are no limits", async () => {
    vi.stubEnv("KV_REST_API_URL", "");
    expect(await allowed(1000, () => allowMeme(SAM))).toBe(1000);
    expect(await allowed(1000, () => allowMessage(SAM))).toBe(1000);
  });
});
