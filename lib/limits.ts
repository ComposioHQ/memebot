import type { Redis } from "@upstash/redis";

/** `notify` means: tell the sender they reached today's limit, then drop the message. */
export type MessageVerdict = "allow" | "notify" | "drop";

const DAY_IN_SECONDS = 24 * 60 * 60;

// Vercel's Upstash store sets the KV_ names; Upstash's own dashboard gives the UPSTASH_ ones.
const STORE_VARIABLES = ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];

/** Limits are off without a store. Once any part of one is configured, a broken store refuses instead of allowing. */
const limitsEnabled = () => STORE_VARIABLES.some((name) => process.env[name]);

/** Counts one meme against the sender's and everyone's daily limits. Throws what to tell the model if it is refused. */
export async function takeMeme(sender: string): Promise<void> {
  if (!limitsEnabled()) return;

  const refusal = await countMeme(sender).catch((error: unknown) => {
    console.error("Could not check the meme limits:", safeReason(error));
    return "The bot can't make memes right now. Tell them to try again later.";
  });
  if (refusal) throw new Error(refusal);
}

async function countMeme(sender: string): Promise<string | undefined> {
  const redis = await connect();
  if (!(await withinLimit(redis, "memes", sender, limitFromEnv("MAX_MEMES_PER_PERSON_PER_DAY", 10), "1 d"))) {
    return "This person has used all their memes for today. Tell them to come back tomorrow.";
  }
  if (!(await withinLimit(redis, "memes", "everyone", limitFromEnv("MAX_MEMES_PER_DAY", 500), "1 d"))) {
    return "The bot is out of memes for today. Tell them to come back tomorrow.";
  }
}

/** Decides whether a message reaches the agent. Photon can deliver a message twice; only the first one counts. */
export async function checkMessage(sender: string, messageId: string): Promise<MessageVerdict> {
  if (!limitsEnabled()) return "allow";

  try {
    return await countMessage(await connect(), sender, messageId);
  } catch (error) {
    console.error("Could not check the message limits:", safeReason(error));
    return "drop";
  }
}

async function countMessage(redis: Redis, sender: string, messageId: string): Promise<MessageVerdict> {
  if (!(await isFirst(redis, `message:${messageId}`))) return "drop";

  const perMinute = limitFromEnv("MAX_MESSAGES_PER_PERSON_PER_MINUTE", 5);
  if (!(await withinLimit(redis, "burst", sender, perMinute, "1 m"))) return "drop";

  const perDay = limitFromEnv("MAX_MESSAGES_PER_PERSON_PER_DAY", 50);
  if (await withinLimit(redis, "messages", sender, perDay, "1 d")) return "allow";

  const today = new Date().toISOString().slice(0, 10);
  return (await isFirst(redis, `notified:${today}:${sender}`)) ? "notify" : "drop";
}

/** True the first time it sees a key, then false for a day. Atomic, so it holds across server instances. */
async function isFirst(redis: Redis, key: string): Promise<boolean> {
  return (await redis.set(`memebot:${key}`, 1, { nx: true, ex: DAY_IN_SECONDS })) === "OK";
}

async function withinLimit(redis: Redis, name: string, id: string, limit: number, window: "1 m" | "1 d"): Promise<boolean> {
  const { Ratelimit } = await import("@upstash/ratelimit");
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.fixedWindow(limit, window),
    prefix: `memebot:${name}`,
    timeout: 0, // By default the limiter allows a request when the store is slow; let it fail instead.
  });
  return (await limiter.limit(id)).success;
}

async function connect(): Promise<Redis> {
  const { Redis } = await import("@upstash/redis");
  return Redis.fromEnv({ retry: { retries: 1 }, signal: () => AbortSignal.timeout(3_000) });
}

function limitFromEnv(name: string, fallback: number): number {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  if (!/^\d+$/.test(value)) throw new Error(`${name} must be a whole number, 0 or more.`);
  return Number(value);
}

/** Upstash errors end with the command (and the sender's number) or the store URL (and its password). Drop both. */
function safeReason(error: unknown): string {
  return String(error instanceof Error ? error.message : error).split(/, command was:|Received:/)[0].trim();
}
