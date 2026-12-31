# TechStash — Tech Seller Prep & Slack Studio

A local-first web app for gathering used tech prices, prepping EXIF-stripped photos, and generating copy-paste listings formatted for Slack (`#for-sale`), Plain Text, or Markdown — with optional **Google Sheets & Google Drive sync** so you can snap photos on your phone and refine listings on your laptop.

## Features

- **Tech Category Templates**: Tailored specs and accessories for Laptops, Game Systems, Peripherals, Phones/Tablets, Audio/Video, and PC Parts.
- **Price Gathering & Comps**: One-click pre-filled searches for eBay Sold, Swappa, PriceCharting, r/hardwareswap, and Amazon Used, plus a comp tracker with suggested Slack pricing and eBay fee-equivalent math.
- **Photo Prep & Collage Studio**: Mobile camera capture (`Take Photo`), drag-and-drop, and `Ctrl+V` clipboard paste; automatic resizing (1600px max) & EXIF/GPS stripping; one-click photo copy to clipboard and multi-photo Slack contact sheet collages.
- **Live Slack Preview & Multi-Item Bundle Mode**: Preview Slack `mrkdwn` in Detailed, Compact, or Casual styles and generate multi-item "Tech Clearout" posts.
- **AI Price & Spec Assistant**:
  - **Antigravity Prompt Bridge**: Copy a pre-filled research prompt into Antigravity (using your Antigravity allotment), then paste the JSON response back to auto-fill specs, comps, and copy.
  - **Direct Gemini API**: Optional 1-click `gemini-2.5-flash` with Google Search grounding + photo Vision (using a local `.env` `GEMINI_API_KEY` in dev or a browser-saved Google AI Studio key).
- **Google Sheets + Google Drive Cloud Sync**: Syncs your inventory table to a `TechStash Inventory` Google Sheet and photos to a `TechStash Photos` Drive folder with a 1-tap **Phone Setup Link**.

## Local Development & Antigravity Agent Chat

```bash
npm install
npm run dev
```

The built-in **AI Agent** tab supports chatting directly with your **local Antigravity agent (`agy` CLI)** using your signed-in Antigravity allotment, as well as local **Ollama** models, OpenAI-compatible local servers (LM Studio, Jan, vLLM), or the Gemini API:

1. **Install Antigravity CLI** (one-time):
   ```bash
   curl -fsSL https://antigravity.google/cli/install.sh | bash
   agy   # sign in once with your Google account
   ```
2. **Using locally with GitHub Pages**: Run the zero-dependency bridge on your laptop so the hosted GitHub Pages site can talk to your local `agy` CLI (and local Ollama):
   ```bash
   npm run agent
   ```
3. **Remote access (e.g. from your phone to your laptop's Antigravity agent)**:
   ```bash
   npm run agent:remote
   ```
   This binds `0.0.0.0:8787` and prints a secure **Bearer Auth Token**. To connect from HTTPS GitHub Pages over the internet/phone, expose it via Cloudflare Tunnel (`cloudflared tunnel --url http://127.0.0.1:8787`) or Tailscale Serve, paste the URL + token in **AI Agent → Settings**, and use **Copy Phone Agent Pair Link**.

## Gmail Receipt Finder

Click **Gmail Receipt** in the Details tab (or **Receipts** in the AI Agent tab) to either:
- **Search Gmail directly** (enable **Gmail API** in the same Google Cloud project as Sheets/Drive Sync; uses read-only `gmail.readonly` scope in your browser), or
- **Paste receipt text** to instantly parse exact product variants (GPU, display refresh rate, storage, switches, color, MSRP, purchase date, and bundled accessories) or send the receipt to your AI Agent for refinement.

## Syncing Between Phone & Laptop (Google Sheets + Drive)

Because TechStash runs as a static app on GitHub Pages with no backend server, it uses browser-side Google OAuth (`drive.file` scope — restricted to files created by this app):

1. Open [Google Cloud Console](https://console.cloud.google.com/apis/dashboard) and create/select a personal project.
2. Enable **Google Sheets API** and **Google Drive API**.
3. Configure the **OAuth consent screen** (External) and add your Google email as a **Test user**.
4. Create an **OAuth 2.0 Client ID → Web application** and add your Authorized JavaScript origins:
   - `https://paulb896.github.io`
   - `http://localhost:5173` (for local dev)
5. In TechStash, click **Cloud Sync**, paste your Client ID, and click **Sign in with Google & Sync**.
6. Click **Copy Phone Setup Link** and open that link on your phone — tap **Sign in with Google & Sync** and your phone and laptop will share the same Google Sheet and Drive photo folder.

## GitHub Pages Deployment

Pushing to `main` automatically builds and deploys via `.github/workflows/deploy.yml`. Make sure **Settings → Pages → Build and deployment → Source** is set to **GitHub Actions** in your repository settings.
