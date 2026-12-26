import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

/**
 * Only in the built app: the dev server needs inline scripts and a web socket.
 * 'unsafe-eval' is for the speech engine (its WebAssembly glue makes functions at run time);
 * no page or script from outside is ever loaded.
 */
const contentSecurity = (): Plugin => ({
  name: 'content-security',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'self'; script-src 'self' blob: 'unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; img-src 'self' data:"
      },
      injectTo: 'head-prepend'
    }
  ]
})

export default defineConfig({
  main: {},
  preload: { build: { externalizeDeps: false } },
  renderer: { plugins: [react(), contentSecurity()] }
})
