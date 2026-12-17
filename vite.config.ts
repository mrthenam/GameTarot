import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { createApi } from './server/api.mjs'; // plain JS, shared with the production server
import { createBotGuard } from './server/botguard.mjs';
import { TAROT } from './src/data/tarot';
import { LINES } from './src/data/lines';

/**
 * The witch only speaks a line whose exact text was recorded (public/voice/manifest.json); any other
 * line plays silent. Say so when the dev server starts and on every build, so a reworded line or a
 * build taken mid-recording doesn't ship quietly.
 */
function voiceCheck(): Plugin {
  return {
    name: 'voice-check',
    buildStart() {
      let recorded: Set<string>;
      try {
        const m = JSON.parse(readFileSync('public/voice/manifest.json', 'utf8')) as Record<string, { t: string }>;
        recorded = new Set(Object.values(m).map((e) => e.t));
      } catch {
        return; // no voice pack at all: the witch is silent by design
      }
      const texts = [...TAROT.map((c) => c.message), ...Object.values(LINES).flat(2).filter(Boolean)];
      const missing = texts.filter((t) => !recorded.has(t));
      if (missing.length) {
        this.warn(`${missing.length} câu thoại chưa có giọng thu, sẽ im lặng (chạy "npm run voice"):\n  ${missing.map((t) => t.slice(0, 60)).join('\n  ')}`);
      }
    },
  };
}

/** In dev the prize API runs inside the Vite server, so `npm run dev` is all you need. */
function tarotApi(): Plugin {
  return {
    name: 'tarot-api',
    configureServer(server) {
      const log = (m: string) => server.config.logger.info(m);
      const api = createApi({ dev: true, log });
      // The bot guard is off in dev so the Playwright capture scripts work; BOT_GUARD=on to try it.
      const guard = createBotGuard({ enabled: process.env.BOT_GUARD === 'on', key: api.guardKey, log });
      server.middlewares.use((req, res, next) => {
        void guard(req, res).then((done) => {
          if (done) return;
          if (req.url?.includes('/api/')) void api(req, res);
          else next();
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  // PORT lets a launcher move the dev server when 5173 is taken.
  server: { host: true, port: Number(process.env.PORT) || 5173 },
  plugins: [tarotApi(), voiceCheck()],
  build: {
    rolldownOptions: {
      input: { main: 'index.html', admin: 'admin.html' },
    },
  },
});
