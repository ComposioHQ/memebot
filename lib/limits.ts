/** Counts a meme, and says whether the sender and everyone combined are within today's limits. */
export async function allowMeme(sender: string): Promise<boolean> {
  return (await within("memes", sender, 10, "1 d")) && (await within("memes", "everyone", 500, "1 d"));
}

/** Counts a message, and says whether the sender is within the limits. */
export async function allowMessage(sender: string): Promise<boolean> {
  return (await within("burst", sender, 5, "1 m")) && (await within("messages", sender, 50, "1 d"));
}

async function within(name: string, id: string, limit: number, window: "1 m" | "1 d"): Promise<boolean> {
  // The store is optional. Vercel's Upstash store sets the first name, Upstash's own dashboard gives the second.
  if (!process.env.KV_REST_API_URL && !process.env.UPSTASH_REDIS_REST_URL) return true;

  try {
    const { Redis } = await import("@upstash/redis");
    const { Ratelimit } = await import("@upstash/ratelimit");
    const limiter = new Ratelimit({
      redis: Redis.fromEnv({ retry: { retries: 1 }, signal: () => AbortSignal.timeout(3_000) }),
      limiter: Ratelimit.fixedWindow(limit, window),
      prefix: `memebot:${name}`,
      timeout: 0, // By default a slow store allows the request.
    });
    return (await limiter.limit(id)).success;
  } catch {
    // Refuse rather than run without limits. The error is not logged: it can contain the sender's number.
    console.error("The usage limits store is unavailable. Check the Upstash store connected to this project.");
    return false;
  }
}
