import { describe, expect, it } from 'vitest'
import { renderMlCallbackPage } from '../src/ml/callback-page.js'

describe('renderMlCallbackPage', () => {
  it('escapes dynamic values and keeps the panel/retry links', () => {
    const html = renderMlCallbackPage({
      status: 'error',
      title: '<script>alert(1)</script>',
      message: 'Error & <b>detail</b>',
      detail: '"quoted"',
      panelUrl: 'http://localhost:5173',
      retryUrl: '/api/ml/auth',
    })

    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('Error &amp; &lt;b&gt;detail&lt;/b&gt;')
    expect(html).toContain('&quot;quoted&quot;')
    expect(html).toContain('href="http://localhost:5173"')
    expect(html).toContain('href="/api/ml/auth"')
  })

  it('does not inject the auto-close script on error pages', () => {
    const html = renderMlCallbackPage({
      status: 'error',
      title: 'Error',
      message: 'No se pudo conectar.',
      panelUrl: 'http://localhost:5173',
    })
    expect(html).not.toContain('setTimeout')
  })
})
