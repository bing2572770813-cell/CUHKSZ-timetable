import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { renderErrorPage } from "@/lib/error-page";
import { routeTree } from "@/routeTree.gen";
import { Route as RootRoute } from "@/routes/__root";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("omits external Google Fonts links from root route head()", async () => {
    const headResult = await RootRoute.options.head?.(
      {} as Parameters<NonNullable<typeof RootRoute.options.head>>[0],
    );
    const links = headResult?.links ?? [];

    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const href = link && "href" in link ? String(link.href ?? "") : "";
      expect(href).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/i);
    }
  });

  it("does not include leftover Lovable metadata in root head", async () => {
    const headResult = await RootRoute.options.head?.({} as never);
    const metaJson = JSON.stringify(headResult?.meta ?? []);
    expect(metaJson).not.toMatch(/lovable/i);
  });

  it("renders a Simplified Chinese server error page without Lovable references", () => {
    const html = renderErrorPage();
    expect(html).toContain('lang="zh-CN"');
    expect(html).toContain("页面加载失败");
    expect(html).toContain("重新加载");
    expect(html).not.toMatch(/lovable/i);
  });
});
