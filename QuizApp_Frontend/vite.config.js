import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import { copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { prerender } from './build/prerender.js'

// Client-side pages. Each gets its own copy of index.html in the build so a
// refresh or direct link (e.g. /dashboard) finds a real file on the host
// instead of a 404. Keep in sync with the <Route> paths in src/App.jsx.
const SPA_ROUTES = ['login', 'register', 'forgot-password', 'reset-password', 'confirm-email', 'terms', 'privacy', 'refunds', 'contact', 'topics', 'dashboard', 'quizzes', 'results', 'analytics', 'leaderboard', 'friends', 'live', 'live/history', 'live/history/game', 'builder', 'builder/edit', 'premium', 'settings', 'settings/sessions', 'error', 'quiz', 'finish', 'admin', 'admin/questions', 'admin/questions/category', 'admin/categories', 'admin/users']

// Then the public pages are pre-built over their copies (build/prerender.js). One
// plugin, because Rollup runs closeBundle hooks of different plugins in parallel.
const spaRouteCopies = () => ({
  name: 'spa-route-copies',
  apply: 'build',
  async closeBundle() {
    const dist = fileURLToPath(new URL('./dist', import.meta.url))
    const index = join(dist, 'index.html')
    for (const route of SPA_ROUTES) {
      mkdirSync(join(dist, route), { recursive: true })
      copyFileSync(index, join(dist, route, 'index.html'))
    }
    // Fallback page for any other unknown path
    copyFileSync(index, join(dist, '404.html'))

    await prerender({ root: fileURLToPath(new URL('.', import.meta.url)), dist })
  },
})

// Readable stack traces in Sentry: when SENTRY_AUTH_TOKEN is set (on Vercel), the build
// makes source maps, uploads them to Sentry, then deletes them so they're never
// published with the site. Without the token, nothing changes.
const uploadSourceMaps = !!process.env.SENTRY_AUTH_TOKEN

// https://vite.dev/config/
export default defineConfig({
  build: {
    sourcemap: uploadSourceMaps ? 'hidden' : false,
  },
  plugins: [
    react(),
    spaRouteCopies(),
    sentryVitePlugin({
      disable: !uploadSourceMaps,
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
      telemetry: false,
    }),
  ],
  server: {
    // In development, forward /api to the local Express server
    // (in production Vercel routes /api to the backend service)
    proxy: {
      '/api': 'http://localhost:8080',
    },
  },
})
