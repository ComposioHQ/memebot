import { defineAgent } from "eve";

export default defineAgent({
  model: "anthropic/claude-sonnet-5.5",
  // Anyone can text the bot, so it only gets the meme tools, not eve's bash, web search or subagents.
  defaultTools: false,
});
