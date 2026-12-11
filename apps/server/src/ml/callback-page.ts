/**
 * Server-rendered HTML for `GET /api/ml/callback`.
 *
 * The Vercel-hosted `callback.html` normally posts the code back to this
 * endpoint with `fetch`, so the browser never sees this page. It is rendered
 * when the callback URL is opened directly (legacy redirect URI, manual
 * debugging, or a failed local bridge) and replaces the raw JSON response.
 */
export interface MlCallbackPageOptions {
  status: 'ok' | 'error'
  title: string
  message: string
  /** Optional second line (ML nickname, OAuth error detail, ...). */
  detail?: string
  panelUrl: string
  /** Optional retry link (usually `/api/ml/auth`). */
  retryUrl?: string
}

export function renderMlCallbackPage(options: MlCallbackPageOptions): string {
  const { status, title, message, detail, panelUrl, retryUrl } = options
  const safeTitle = escapeHtml(title)
  const safeMessage = escapeHtml(message)
  const safeDetail = detail ? escapeHtml(detail) : ''
  const safePanelUrl = escapeHtml(panelUrl)
  const safeRetryUrl = retryUrl ? escapeHtml(retryUrl) : ''

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <meta name="robots" content="noindex" />
    <title>${safeTitle} · Solva</title>
    <style>
      :root {
        color-scheme: light dark;
        --paper: #f4f3ef;
        --card: #ffffff;
        --ink: #13120e;
        --muted: #5c584f;
        --accent: #ffd43b;
        --accent-ink: #13120e;
        --good: #0b7550;
        --bad: #ad3620;
        --border: rgb(19 18 14 / 0.1);
        --sans: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --paper: #0c0d10;
          --card: #15171b;
          --ink: #f5f2ea;
          --muted: #b3ad9f;
          --accent: #ffd84a;
          --accent-ink: #13120e;
          --good: #4fdaa2;
          --bad: #ff8a70;
          --border: rgb(245 242 234 / 0.12);
        }
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100dvh;
        display: grid;
        place-items: center;
        padding: 24px;
        background: var(--paper);
        color: var(--ink);
        font-family: var(--sans);
        font-size: 15px;
        line-height: 1.45;
        letter-spacing: -0.006em;
        -webkit-font-smoothing: antialiased;
      }
      main {
        width: 100%;
        max-width: 440px;
        padding: 30px 28px 26px;
        border: 1px solid var(--border);
        border-radius: 24px;
        background: var(--card);
        box-shadow: 0 1px 2px rgb(19 18 14 / 0.04), 0 18px 40px -24px rgb(19 18 14 / 0.3);
        text-align: center;
      }
      .logo {
        width: 52px;
        height: 52px;
        margin: 0 auto 16px;
        border-radius: 15px;
        background: var(--accent);
        color: var(--accent-ink);
        display: grid;
        place-items: center;
      }
      h1 {
        margin: 0 0 8px;
        font-size: 20px;
        font-weight: 650;
        letter-spacing: -0.024em;
      }
      h1[data-state='ok'] { color: var(--good); }
      h1[data-state='error'] { color: var(--bad); }
      p { margin: 0; color: var(--muted); font-size: 14px; }
      p.detail {
        margin-top: 10px;
        padding: 9px 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--ink) 5%, transparent);
        color: var(--ink);
        font-size: 13px;
        word-break: break-word;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 8px;
        margin-top: 22px;
      }
      a, button {
        appearance: none;
        border: 0;
        border-radius: 999px;
        padding: 10px 18px;
        font: inherit;
        font-size: 14px;
        font-weight: 600;
        text-decoration: none;
        cursor: pointer;
      }
      .primary { background: var(--accent); color: var(--accent-ink); }
      .secondary { background: transparent; color: var(--ink); border: 1px solid var(--border); }
      .hint { margin-top: 14px; font-size: 12px; color: var(--muted); }
    </style>
  </head>
  <body>
    <main>
      <div class="logo" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="26" height="26" fill="currentColor" aria-hidden="true">
          <path d="M12.5 32 V20 C12.5 15.858 15.858 12.5 20 12.5 H32 V20.5 A11.5 11.5 0 0 0 20.5 32 Z" />
          <path d="M51.5 32 V44 C51.5 48.142 48.142 51.5 44 51.5 H32 V43.5 A11.5 11.5 0 0 0 43.5 32 Z" />
          <circle cx="32" cy="32" r="7.2" />
        </svg>
      </div>
      <h1 data-state="${status}">${safeTitle}</h1>
      <p>${safeMessage}</p>
      ${safeDetail ? `<p class="detail">${safeDetail}</p>` : ''}
      <div class="actions">
        <a class="primary" href="${safePanelUrl}">Volver a Solva</a>
        <button class="secondary" type="button" onclick="window.close()">Cerrar pestaña</button>
        ${safeRetryUrl ? `<a class="secondary" href="${safeRetryUrl}">Reintentar</a>` : ''}
      </div>
      <p class="hint">Podés cerrar esta pestaña y volver a la app.</p>
    </main>
    ${
      status === 'ok'
        ? `<script>
      // The panel opens this flow with window.open(); closing is a courtesy,
      // never a requirement. The button stays visible if the browser blocks it.
      setTimeout(function () { try { window.close() } catch (_) {} }, 2500)
    </script>`
        : ''
    }
  </body>
</html>`
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
