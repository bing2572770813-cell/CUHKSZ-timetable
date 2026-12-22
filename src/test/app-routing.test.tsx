import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { Route as RootRoute } from "@/routes/__root";
import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("omits Lovable placeholder metadata from root head()", async () => {
    const headResult = await RootRoute.options.head?.({} as never);
    const meta = headResult?.meta ?? [];
    const serialized = JSON.stringify(meta);

    expect(serialized).not.toMatch(/Lovable/i);
    expect(meta).toContainEqual({ name: "author", content: "选课试排器" });
  });
});
