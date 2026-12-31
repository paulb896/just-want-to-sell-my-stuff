import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    base: './',
    plugins: [
      react(),
      {
        name: 'local-ai-proxy',
        configureServer(server) {
          const ollamaHost = env.OLLAMA_HOST || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';

          server.middlewares.use('/api/ai/status', async (_req, res) => {
            let ollamaRunning = false;
            let ollamaModels: string[] = [];
            try {
              const r = await fetch(`${ollamaHost}/api/tags`, { signal: AbortSignal.timeout(1500) });
              if (r.ok) {
                const data = (await r.json()) as { models?: Array<{ name: string }> };
                ollamaRunning = true;
                ollamaModels = Array.isArray(data.models) ? data.models.map((m) => m.name) : [];
              }
            } catch {
              // Ollama not running locally
            }
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                hasServerGeminiKey: Boolean(env.GEMINI_API_KEY || process.env.GEMINI_API_KEY),
                ollamaRunning,
                ollamaModels,
              })
            );
          });

          server.middlewares.use('/api/local/ollama/chat', async (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            try {
              const chunks: Buffer[] = [];
              for await (const chunk of req) {
                chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
              }
              const body = Buffer.concat(chunks).toString('utf-8');
              const upstream = await fetch(`${ollamaHost}/api/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
              });
              const text = await upstream.text();
              res.statusCode = upstream.status;
              res.setHeader('Content-Type', 'application/json');
              res.end(text);
            } catch (err) {
              res.statusCode = 502;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Could not reach local Ollama server',
                })
              );
            }
          });

          server.middlewares.use('/api/ai/gemini', async (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }

            const apiKey = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY;
            if (!apiKey) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'No GEMINI_API_KEY configured in server environment.' }));
              return;
            }

            try {
              const chunks: Buffer[] = [];
              for await (const chunk of req) {
                chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
              }
              const body = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
              const model = body.model || 'gemini-2.5-flash';
              const payload = body.payload;

              const upstream = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                }
              );

              const text = await upstream.text();
              res.statusCode = upstream.status;
              res.setHeader('Content-Type', 'application/json');
              res.end(text);
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Unexpected server error',
                })
              );
            }
          });
        },
      },
    ],
    build: {
      target: 'esnext',
    },
  };
});
