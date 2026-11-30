import { expect, it } from "vitest";

import agent from "../agent/agent";

it("gives people texting the bot none of eve's default tools, such as bash and web search", () => {
  expect(agent).toMatchObject({ defaultTools: false });
});
