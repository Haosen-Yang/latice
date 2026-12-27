import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [
    react(),
    // Keep translations readable in source. Bundle one shared key list and
    // one lazy value array per locale, instead of shipping eight key lists.
    {
      name: 'latice-locales',
      enforce: 'pre',
      transform(source, id) {
        if (!/\/src\/i18n\/locales\/[\w-]+\.json(\?keys)?$/.test(id)) return
        const messages = JSON.parse(source)
        const keys = Object.keys(messages).sort()
        return JSON.stringify(id.endsWith('?keys') ? keys : keys.map((key) => messages[key]))
      },
    },
    {
      name: 'latice-android-start',
      apply: (_, env) => env.mode === 'android',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) =>
          html
            .replace('/src/main.tsx', '/src/phone-start.ts')
            .replace('<link rel="stylesheet" href="/fonts/faces.css" />', ''),
      },
    },
  ],
  server: { proxy: { '/api': 'http://127.0.0.1:4173' } },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.spec.ts'] },
})
