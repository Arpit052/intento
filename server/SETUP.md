# Put your Gemini key on a free Cloudflare server (one time, ~10 minutes)

Your key goes into Cloudflare as a **Secret**. Nobody can see it — not users, not GitHub.
The extension only knows the server's address, which is safe to share.

## A. Create the server
1. Go to **dash.cloudflare.com** and sign up (free).
2. In the left menu open **Compute (Workers)** → **Workers & Pages** → **Create**.
3. Choose **Start with Hello World** (or "Create Worker"). Name it `intent-ai` → **Deploy**.
4. Click **Edit code**. Delete everything in the editor, paste the whole of `server/worker.js`, then click **Deploy**.

## B. Add your key as a Secret
5. Go back to the worker → **Settings** → **Variables and Secrets** → **Add**.
6. Type: **Secret** · Name: `GEMINI_API_KEY` · Value: your Gemini key (from aistudio.google.com/apikey) → **Deploy** / **Save**.

## C. Connect the extension
7. Copy the worker's address shown on its page, e.g. `https://intent-ai.yourname.workers.dev`.
   (Opening it in the browser should say "Intento AI server is running. POST only.")
8. Open `shared.js` in the extension folder with Notepad / any text editor. Near the top, change
   `const PROXY_URL = '';`
   to
   `const PROXY_URL = 'https://intent-ai.yourname.workers.dev';`
   and save.
9. Go to `chrome://extensions` → Intento → 🔄 reload. Open Intento **Settings** → it should say
   "✓ AI is on (Intento server)". Click **Test AI**.

## Safety notes
- Don't turn on billing in Google AI Studio / Google Cloud. On the free tier the worst case is that the daily limit runs out — you can never get a bill.
- The server only accepts calls from browser extensions, only forwards short prompts to a cheap Flash-Lite model, and limits each IP to 60 calls per hour.
- If you ever think the key leaked: delete it in AI Studio, create a new one, and update the Secret (step 6). No extension update needed.
