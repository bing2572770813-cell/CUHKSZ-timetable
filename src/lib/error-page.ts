export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>页面加载失败｜选课试排器</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      :root { color-scheme: light; }
      body {
        font: 15px/1.6 "IBM Plex Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif;
        background: #f8f6f0;
        color: #20312c;
        display: grid;
        place-items: center;
        min-height: 100vh;
        margin: 0;
        padding: 1.5rem;
      }
      .card {
        max-width: 26rem;
        width: 100%;
        text-align: center;
        background: #fdfcf9;
        border: 1px solid #e2ddd2;
        border-radius: 0.75rem;
        padding: 2rem 1.75rem;
        box-shadow: 0 1px 3px rgba(32, 49, 44, 0.06);
      }
      h1 { font-size: 1.25rem; font-weight: 600; margin: 0 0 0.5rem; letter-spacing: -0.01em; }
      p { color: #5b6d66; font-size: 0.875rem; margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 2.25rem;
        padding: 0.5rem 1rem;
        border-radius: 0.5rem;
        font: inherit;
        font-size: 0.875rem;
        font-weight: 500;
        cursor: pointer;
        text-decoration: none;
        border: 1px solid transparent;
        transition: opacity 0.15s ease, background-color 0.15s ease;
      }
      a:focus-visible, button:focus-visible { outline: 2px solid #1f5c4e; outline-offset: 2px; }
      .primary { background: #265c4b; color: #f8f6f0; }
      .primary:hover { opacity: 0.92; }
      .secondary { background: #f8f6f0; color: #20312c; border-color: #d6d0c4; }
      .secondary:hover { background: #efeadd; }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>页面加载失败</h1>
      <p>服务器处理请求时遇到异常，请尝试重新加载或返回选课试排器首页。</p>
      <div class="actions">
        <a class="primary" href="">重新加载</a>
        <a class="secondary" href="/">返回首页</a>
      </div>
    </main>
  </body>
</html>`;
}
