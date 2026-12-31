import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function findAgyBinary(): string | null {
  if (process.env.AGY_BIN && fs.existsSync(process.env.AGY_BIN)) {
    return process.env.AGY_BIN;
  }
  const candidates = [
    path.join(os.homedir(), '.local', 'bin', 'agy'),
    '/usr/local/bin/agy',
    '/opt/homebrew/bin/agy',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  try {
    const resolved = execFileSync('which', ['agy'], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (resolved) return resolved;
  } catch {
    // Not installed on PATH
  }
  return null;
}

function runAgyPrompt(agyBin: string, prompt: string, model?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = ['-p', prompt];
    if (model && model !== 'default') {
      args.push('--model', model);
    }

    const child = spawn(agyBin, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Antigravity CLI timed out after 120 seconds.'));
    }, 120_000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf-8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf-8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout.trim()) {
        reject(new Error(stderr.trim() || `agy exited with code ${code}`));
      } else {
        resolve(stdout.trim());
      }
    });
  });
}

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
            const agyBin = findAgyBinary();
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                hasServerGeminiKey: Boolean(env.GEMINI_API_KEY || process.env.GEMINI_API_KEY),
                agyAvailable: Boolean(agyBin),
                ollamaRunning,
                ollamaModels,
              })
            );
          });

          server.middlewares.use('/api/local/antigravity/chat', async (req, res) => {
            if (req.method !== 'POST') {
              res.statusCode = 405;
              res.end('Method Not Allowed');
              return;
            }
            const agyBin = findAgyBinary();
            if (!agyBin) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error:
                    'Antigravity CLI (agy) is not installed yet. Install with: curl -fsSL https://antigravity.google/cli/install.sh | bash',
                })
              );
              return;
            }
            try {
              const chunks: Buffer[] = [];
              for await (const chunk of req) {
                chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
              }
              const body = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
                messages?: Array<{ role: string; content: string }>;
                model?: string;
              };
              const messages = body.messages || [];
              const sys = messages.find((m) => m.role === 'system')?.content || '';
              const turns = messages
                .filter((m) => m.role !== 'system')
                .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
                .join('\n\n');
              const prompt = `${sys}\n\nConversation:\n${turns}\n\nRespond to the latest User message now.`;
              const reply = await runAgyPrompt(agyBin, prompt, body.model);
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ reply, model: body.model || 'default' }));
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Antigravity CLI error',
                })
              );
            }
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
