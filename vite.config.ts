import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [
    react(),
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
