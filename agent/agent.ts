import { defineAgent } from "eve";

export default defineAgent({
  model: "meta/muse-wonder-1.0",
  // Anyone can text the bot, so it only gets the meme tools, not eve's bash, web search or subagents.
  defaultTools: false,
});
