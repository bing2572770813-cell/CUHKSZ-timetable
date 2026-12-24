import { createRouter } from "@tanstack/react-router";

import { getCspNonce } from "./lib/csp-nonce";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const nonce = getCspNonce();
  const router = createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    ...(nonce ? { ssr: { nonce } } : {}),
  });

  return router;
};
