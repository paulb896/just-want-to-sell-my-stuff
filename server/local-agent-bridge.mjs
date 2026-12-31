#!/usr/bin/env node
/**
 * TechStash Local Agent Bridge (zero-dependency Node HTTP server)
 *
 * Run with: npm run agent
 * Connects TechStash (both localhost and GitHub Pages) to your local AI setup:
 *   - Antigravity CLI (`agy -p ...`) — uses your signed-in Antigravity allotment
 *   - Local Ollama (http://127.0.0.1:11434)
 *   - Local GEMINI_API_KEY in .env (with Google Search grounding)
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

const PORT = Number(process.env.AGENT_BRIDGE_PORT || 8787);
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';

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

function findAgyBinary() {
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
    const resolved = execFileSync('which', ['agy'], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (resolved) return resolved;
  } catch {
    // Not on PATH
  }
  return null;
}

function formatMessagesForCli(messages) {
  const sys = messages.find((m) => m.role === 'system')?.content || '';
  const turns = messages
    .filter((m) => m.role !== 'system')
    .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
    .join('\n\n');
  return `${sys}\n\nConversation:\n${turns}\n\nRespond to the latest User message now.`;
}

function runAgyPrompt(agyBin, prompt, model) {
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
    const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(2000) });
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
      const agyBin = findAgyBinary();
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          bridge: 'techstash-local-agent-bridge',
          agyAvailable: Boolean(agyBin),
          agyBin: agyBin || null,
          ollamaRunning: ollama.running,
          ollamaModels: ollama.models,
          hasGeminiKey: Boolean(GEMINI_API_KEY),
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/chat') {
      const body = await readJsonBody(req);
      const { provider = 'antigravity', model, messages = [], temperature = 0.3 } = body;

      if (provider === 'antigravity') {
        const agyBin = findAgyBinary();
        if (!agyBin) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error:
                'Antigravity CLI (agy) not found on this machine. Install it with: curl -fsSL https://antigravity.google/cli/install.sh | bash',
            })
          );
          return;
        }
        const prompt = formatMessagesForCli(messages);
        const reply = await runAgyPrompt(agyBin, prompt, model);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ reply, model: model && model !== 'default' ? `agy (${model})` : 'agy' }));
        return;
      }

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

      // Local Ollama
      const chosenModel = model || 'llama3.2:latest';
      const upstream = await fetch(`${OLLAMA_HOST}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: chosenModel,
          messages,
          stream: false,
          options: { temperature, num_predict: 380 },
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
  const agyBin = findAgyBinary();
  console.log(`\n✨ TechStash Local Agent Bridge running at http://127.0.0.1:${PORT}`);
  console.log(`   Antigravity CLI (agy): ${agyBin ? `Connected (${agyBin})` : 'Not installed yet'}`);
  console.log(
    `   Ollama (${OLLAMA_HOST}): ${ollama.running ? `Connected (${ollama.models.length} models)` : 'Not detected'}`
  );
  console.log(`   Local GEMINI_API_KEY: ${GEMINI_API_KEY ? 'Configured' : 'Not set'}\n`);
});
