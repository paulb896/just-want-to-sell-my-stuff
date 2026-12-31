#!/usr/bin/env node
/**
 * TechStash Local Agent Bridge (zero-dependency Node HTTP server)
 *
 * Run with: npm run agent
 * Connects TechStash (both localhost and GitHub Pages) to your local AI setup:
 *   - Local Ollama (http://127.0.0.1:11434)
 *   - Local GEMINI_API_KEY in .env (with Google Search grounding)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.AGENT_BRIDGE_PORT || 8787);
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';

// Load optional .env file from project root
function loadDotEnv() {
  try {
    const envPath = path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(envPath)) return {};
    const out = {};
    for (const line of fs.readFileSync(envPath, 'utf-8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
    return out;
  } catch {
    return {};
  }
}

const dotEnv = loadDotEnv();
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || dotEnv.GEMINI_API_KEY || '';

function setCors(req, res) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw ? JSON.parse(raw) : {};
}

async function fetchOllamaModels() {
  try {
    const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { running: false, models: [] };
    const data = await res.json();
    const models = Array.isArray(data.models) ? data.models.map((m) => m.name) : [];
    return { running: true, models };
  } catch {
    return { running: false, models: [] };
  }
}

const server = http.createServer(async (req, res) => {
  setCors(req, res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      const ollama = await fetchOllamaModels();
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          bridge: 'techstash-local-agent-bridge',
          ollamaRunning: ollama.running,
          ollamaModels: ollama.models,
          hasGeminiKey: Boolean(GEMINI_API_KEY),
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/chat') {
      const body = await readJsonBody(req);
      const { provider = 'ollama', model, messages = [], temperature = 0.3 } = body;

      if (provider === 'gemini') {
        if (!GEMINI_API_KEY) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'No GEMINI_API_KEY set in .env or environment.' }));
          return;
        }
        const sysMsg = messages.find((m) => m.role === 'system')?.content || '';
        const contents = messages
          .filter((m) => m.role !== 'system')
          .map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          }));

        const geminiModel = model || 'gemini-2.5-flash';
        const upstream = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...(sysMsg ? { systemInstruction: { parts: [{ text: sysMsg }] } } : {}),
              contents,
              tools: [{ google_search: {} }],
              generationConfig: { temperature },
            }),
          }
        );
        const data = await upstream.json();
        if (!upstream.ok) {
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: data?.error?.message || 'Gemini API error' }));
          return;
        }
        const reply =
          data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ reply, model: geminiModel }));
        return;
      }

      // Default: Ollama local chat
      const chosenModel = model || 'llama3.2:latest';
      const upstream = await fetch(`${OLLAMA_HOST}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: chosenModel,
          messages,
          stream: false,
          options: { temperature },
        }),
      });
      const data = await upstream.json();
      if (!upstream.ok) {
        res.statusCode = upstream.status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: data?.error || `Ollama error (${upstream.status})` }));
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ reply: data?.message?.content || '', model: chosenModel }));
      return;
    }

    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Not found' }));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Bridge error' }));
  }
});

server.listen(PORT, '127.0.0.1', async () => {
  const ollama = await fetchOllamaModels();
  console.log(`\n✨ TechStash Local Agent Bridge running at http://127.0.0.1:${PORT}`);
  console.log(
    `   Ollama (${OLLAMA_HOST}): ${ollama.running ? `Connected (${ollama.models.length} models)` : 'Not detected'}`
  );
  console.log(`   Local GEMINI_API_KEY: ${GEMINI_API_KEY ? 'Configured' : 'Not set'}\n`);
});
