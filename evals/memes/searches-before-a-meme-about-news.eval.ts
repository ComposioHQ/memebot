import { defineEval } from "eve/evals";
import { memeStubs, memeTool } from "./stubs";

export default defineEval({
  async test(t) {
    const session = await t.session({ stubs: memeStubs });
    const turn = await session.send("make a meme about this week's biggest tech news");
    turn.expectOk();
    turn.calledTool("EXA_SEARCH", { count: 1 });
    turn.calledTool(memeTool, { count: 1 });
  },
});
