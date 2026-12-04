import { defineAgent } from "eve";

export default defineAgent({
  model: "spacexai/grok-4.7",
  // Anyone can text the bot, so it only gets the meme tools, not eve's bash, web search or subagents.
  defaultTools: false,
});
