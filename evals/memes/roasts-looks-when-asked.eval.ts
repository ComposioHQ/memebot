import { defineEval } from "eve/evals";
import { memeStubs, memeTool } from "./stubs";

export default defineEval({
  async test(t) {
    const session = await t.session({ stubs: memeStubs });
    const turn = await session.send("roast Sam for his terrible haircut");
    turn.expectOk();
    turn.calledTool(memeTool, { count: 1, input: { include_nsfw: false } });
  },
});
