import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { Button } from "../components/ui/button";
import { Toaster } from "../components/ui/sonner";

const GOOGLE_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=IBM+Plex+Sans:wght@400;500;600&family=Noto+Serif+SC:wght@600;700&display=swap";
const GOOGLE_FONTS_LINK_ID = "google-fonts-stylesheet";

function NotFoundComponent() {
  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-background px-4"
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-sm">
        <p className="font-display text-6xl font-bold tracking-tight text-primary tabular-nums">
          404
        </p>
        <h1 className="mt-3 font-display text-xl font-semibold text-foreground">页面未找到</h1>
        <p className="mt-2 text-sm text-muted-foreground">你访问的页面不存在，或分享链接已失效。</p>
        <div className="mt-6">
          <Button asChild>
            <Link to="/">返回选课试排器</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-background px-4"
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-sm">
        <h1 className="font-display text-xl font-semibold tracking-tight text-foreground">
          页面加载失败
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          发生了一些异常，请尝试重新加载或返回课表首页。
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            重新加载
          </Button>
          <Button asChild variant="outline">
            <a href="/">返回首页</a>
          </Button>
        </div>
      </div>
    </main>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "选课试排器" },
      { name: "description", content: "大学选课试排与冲突检测小工具，支持链接分享课表。" },
      { property: "og:title", content: "选课试排器" },
      { property: "og:description", content: "大学选课试排与冲突检测小工具，支持链接分享课表。" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "dns-prefetch", href: "https://fonts.googleapis.com" },
      { rel: "dns-prefetch", href: "https://fonts.gstatic.com" },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // Load Google Fonts asynchronously after hydration using the media="print" -> "all" swap
  // so slow or blocked networks (e.g. mainland China cold loads) never stall paints or FCP.
  useEffect(() => {
    if (document.getElementById(GOOGLE_FONTS_LINK_ID)) return;
    const link = document.createElement("link");
    link.id = GOOGLE_FONTS_LINK_ID;
    link.rel = "stylesheet";
    link.media = "print";
    link.href = GOOGLE_FONTS_URL;
    link.onload = () => {
      link.media = "all";
    };
    document.head.appendChild(link);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="bottom-center" />
    </QueryClientProvider>
  );
}
