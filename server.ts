import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE_NAME = 'omnia_m365_sid';

interface M365AccountTokens {
  email: string;
  displayName: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
}

// Server-side in-memory store keyed by session ID -> map of email(lower) -> tokens
const sessionStore = new Map<string, Map<string, M365AccountTokens>>();
// Pending OAuth state -> { sid, redirectUri, createdAt }
const pendingStates = new Map<string, { sid: string; redirectUri: string; createdAt: number }>();

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function getOrCreateSessionId(req: Request, res: Response): string {
  const cookies = parseCookies(req);
  let sid = cookies[SESSION_COOKIE_NAME];
  if (!sid || !/^[a-f0-9]{24,64}$/.test(sid)) {
    sid = crypto.randomBytes(24).toString('hex');
  }
  res.cookie(SESSION_COOKIE_NAME, sid, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
  return sid;
}

function getBaseUrl(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  const protoHeader = (req.headers['x-forwarded-proto'] as string) || '';
  const proto = protoHeader.split(',')[0].trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function getMicrosoftConfig() {
  const clientId = (process.env.MICROSOFT_CLIENT_ID || '').trim();
  const clientSecret = (process.env.MICROSOFT_CLIENT_SECRET || '').trim();
  const tenantId = (process.env.MICROSOFT_TENANT_ID || 'common').trim() || 'common';
  const configured =
    Boolean(clientId) &&
    Boolean(clientSecret) &&
    clientId !== 'MY_MICROSOFT_CLIENT_ID' &&
    clientSecret !== 'MY_MICROSOFT_CLIENT_SECRET';
  return { clientId, clientSecret, tenantId, configured };
}

function parseRecipientEmails(rawTo: string): string[] {
  return (rawTo || '')
    .split(/[;,]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes('@'));
}

function wrapEmailHtml(bodyHtml: string): string {
  if (/<\s*html[\s>]/i.test(bodyHtml)) return bodyHtml;
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #1e293b; line-height: 1.5;">
${bodyHtml}
</body>
</html>`;
}

async function refreshAccessTokenIfNeeded(
  account: M365AccountTokens
): Promise<M365AccountTokens> {
  if (Date.now() < account.expiresAt - 60_000) {
    return account;
  }
  if (!account.refreshToken) {
    throw new Error('Token Microsoft 365 scaduto. Ricollega il tuo account Outlook.');
  }
  const { clientId, clientSecret, tenantId, configured } = getMicrosoftConfig();
  if (!configured) {
    throw new Error('Credenziali Microsoft Azure OAuth non configurate sul server.');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: account.refreshToken,
    scope: 'openid profile email offline_access User.Read Mail.Send Mail.ReadWrite',
  });

  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }
  );
  const json = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };
  if (!tokenRes.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || 'Impossibile rinnovare il token Microsoft 365.');
  }

  account.accessToken = json.access_token;
  if (json.refresh_token) account.refreshToken = json.refresh_token;
  account.expiresAt = Date.now() + (Number(json.expires_in) || 3600) * 1000;
  return account;
}

function getAccountFromSession(req: Request, fromEmail?: string): M365AccountTokens | null {
  const cookies = parseCookies(req);
  const sid = cookies[SESSION_COOKIE_NAME];
  if (!sid) return null;
  const accountsMap = sessionStore.get(sid);
  if (!accountsMap || accountsMap.size === 0) return null;

  if (fromEmail && fromEmail.trim()) {
    const exact = accountsMap.get(fromEmail.trim().toLowerCase());
    if (exact) return exact;
  }
  return Array.from(accountsMap.values())[0] || null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '4mb' }));

  // 1. Microsoft 365 OAuth Status & Connected Accounts
  app.get('/api/ms-auth/status', (req: Request, res: Response) => {
    const { configured, tenantId } = getMicrosoftConfig();
    const cookies = parseCookies(req);
    const sid = cookies[SESSION_COOKIE_NAME];
    const map = sid ? sessionStore.get(sid) : undefined;
    const accounts = map
      ? Array.from(map.values()).map((a) => ({
          email: a.email,
          displayName: a.displayName,
          expiresAt: a.expiresAt,
        }))
      : [];

    const currentOriginCallback = `${getBaseUrl(req)}/auth/microsoft/callback`;
    res.json({
      configured,
      tenantId,
      accounts,
      currentCallbackUrl: currentOriginCallback,
    });
  });

  // 2. Generate Authorize URL for Popup
  app.get('/api/ms-auth/url', (req: Request, res: Response) => {
    const { clientId, configured, tenantId } = getMicrosoftConfig();
    const baseUrl = getBaseUrl(req);
    const redirectUri = `${baseUrl}/auth/microsoft/callback`;

    if (!configured) {
      res.status(400).json({
        error:
          'Variabili MICROSOFT_CLIENT_ID e MICROSOFT_CLIENT_SECRET non configurate nei Secrets di ambiente.',
        redirectUri,
      });
      return;
    }

    const sid = getOrCreateSessionId(req, res);
    const state = crypto.randomBytes(20).toString('hex');
    pendingStates.set(state, { sid, redirectUri, createdAt: Date.now() });

    // Clean old pending states (> 15 min)
    const now = Date.now();
    for (const [k, v] of pendingStates.entries()) {
      if (now - v.createdAt > 15 * 60 * 1000) pendingStates.delete(k);
    }

    const loginHint = typeof req.query.loginHint === 'string' ? req.query.loginHint.trim() : '';
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: 'openid profile email offline_access User.Read Mail.Send Mail.ReadWrite',
      state,
      prompt: 'select_account',
    });
    if (loginHint) {
      params.set('login_hint', loginHint);
    }

    const url = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize?${params.toString()}`;
    res.json({ url, redirectUri });
  });

  // 3. OAuth Callback Route (handles both /auth/microsoft/callback and trailing slash)
  const handleMicrosoftCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const oauthErr = typeof req.query.error === 'string' ? req.query.error : '';
    const oauthErrDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';

    if (oauthErr || !code) {
      const msg = oauthErrDesc || oauthErr || 'Autorizzazione Microsoft annullata o negata.';
      res.status(400).send(`<!DOCTYPE html>
<html><body>
<script>
  if (window.opener) {
    window.opener.postMessage({ type: 'MS_OAUTH_ERROR', error: ${JSON.stringify(msg)} }, '*');
    window.close();
  }
</script>
<p style="font-family:sans-serif;padding:24px;">Errore collegamento Microsoft 365: ${msg.replace(/</g, '&lt;')}</p>
</body></html>`);
      return;
    }

    const stateEntry = pendingStates.get(state);
    if (stateEntry) pendingStates.delete(state);

    const { clientId, clientSecret, tenantId, configured } = getMicrosoftConfig();
    if (!configured) {
      res.status(500).send('Microsoft OAuth non configurato.');
      return;
    }

    const redirectUri = stateEntry?.redirectUri || `${getBaseUrl(req)}/auth/microsoft/callback`;
    const sid = stateEntry?.sid || getOrCreateSessionId(req, res);

    try {
      const tokenBody = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        scope: 'openid profile email offline_access User.Read Mail.Send Mail.ReadWrite',
      });

      const tokenRes = await fetch(
        `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenBody.toString(),
        }
      );
      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error_description?: string;
        error?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(
          tokenJson.error_description || tokenJson.error || 'Errore scambio token Microsoft.'
        );
      }

      const meRes = await fetch('https://graph.microsoft.com/v1.0/me', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const meJson = (await meRes.json()) as {
        mail?: string;
        userPrincipalName?: string;
        displayName?: string;
      };
      const email = (meJson.mail || meJson.userPrincipalName || '').trim();
      const displayName = (meJson.displayName || email).trim();

      if (!email) {
        throw new Error('Impossibile leggere l’indirizzo email dal profilo Microsoft 365.');
      }

      let map = sessionStore.get(sid);
      if (!map) {
        map = new Map<string, M365AccountTokens>();
        sessionStore.set(sid, map);
      }
      map.set(email.toLowerCase(), {
        email,
        displayName,
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token,
        expiresAt: Date.now() + (Number(tokenJson.expires_in) || 3600) * 1000,
      });

      res.cookie(SESSION_COOKIE_NAME, sid, {
        httpOnly: true,
        sameSite: 'none',
        secure: true,
        path: '/',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });

      res.send(`<!DOCTYPE html>
<html>
<body>
<script>
  if (window.opener) {
    window.opener.postMessage({
      type: 'MS_OAUTH_SUCCESS',
      email: ${JSON.stringify(email)},
      displayName: ${JSON.stringify(displayName)}
    }, '*');
    window.close();
  } else {
    window.location.href = '/';
  }
</script>
<p style="font-family:sans-serif;padding:24px;">Account ${email.replace(/</g, '&lt;')} collegato con successo. Puoi chiudere questa finestra.</p>
</body>
</html>`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Errore OAuth Microsoft 365';
      res.status(500).send(`<!DOCTYPE html>
<html><body>
<script>
  if (window.opener) {
    window.opener.postMessage({ type: 'MS_OAUTH_ERROR', error: ${JSON.stringify(msg)} }, '*');
    window.close();
  }
</script>
<p style="font-family:sans-serif;padding:24px;">Errore: ${msg.replace(/</g, '&lt;')}</p>
</body></html>`);
    }
  };

  app.get('/auth/microsoft/callback', handleMicrosoftCallback);
  app.get('/auth/microsoft/callback/', handleMicrosoftCallback);

  // 4. Send Email directly via Microsoft Graph (/me/sendMail)
  app.post('/api/ms-auth/send', async (req: Request, res: Response) => {
    try {
      const { fromEmail, to, subject, body, bodyHtml } = req.body as {
        fromEmail?: string;
        to?: string;
        subject?: string;
        body?: string;
        bodyHtml?: string;
      };

      const account = getAccountFromSession(req, fromEmail);
      if (!account) {
        res.status(401).json({
          error: 'Nessun account Microsoft 365 collegato. Connetti Outlook 365 prima di inviare.',
        });
        return;
      }

      const recipients = parseRecipientEmails(to || '');
      if (recipients.length === 0) {
        res.status(400).json({ error: 'Nessun indirizzo email destinatario valido.' });
        return;
      }

      const fresh = await refreshAccessTokenIfNeeded(account);
      const isHtml = Boolean(bodyHtml && bodyHtml.trim().length > 0);
      const graphPayload = {
        message: {
          subject: subject || '(Senza oggetto)',
          body: {
            contentType: isHtml ? 'HTML' : 'Text',
            content: isHtml ? wrapEmailHtml(bodyHtml!) : (body || ''),
          },
          toRecipients: recipients.map((address) => ({
            emailAddress: { address },
          })),
        },
        saveToSentItems: true,
      };

      const graphRes = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fresh.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(graphPayload),
      });

      if (!graphRes.ok) {
        const errText = await graphRes.text();
        throw new Error(`Microsoft Graph sendMail errore (${graphRes.status}): ${errText}`);
      }

      res.json({ ok: true, sentFrom: fresh.email, recipients });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Errore invio Microsoft 365';
      res.status(500).json({ error: message });
    }
  });

  // 5. Save Draft in Outlook 365 Mailbox (/me/messages)
  app.post('/api/ms-auth/draft', async (req: Request, res: Response) => {
    try {
      const { fromEmail, to, subject, body, bodyHtml } = req.body as {
        fromEmail?: string;
        to?: string;
        subject?: string;
        body?: string;
        bodyHtml?: string;
      };

      const account = getAccountFromSession(req, fromEmail);
      if (!account) {
        res.status(401).json({
          error: 'Nessun account Microsoft 365 collegato. Connetti Outlook 365 prima di salvare la bozza.',
        });
        return;
      }

      const recipients = parseRecipientEmails(to || '');
      const fresh = await refreshAccessTokenIfNeeded(account);
      const isHtml = Boolean(bodyHtml && bodyHtml.trim().length > 0);

      const draftPayload = {
        subject: subject || '(Senza oggetto)',
        body: {
          contentType: isHtml ? 'HTML' : 'Text',
          content: isHtml ? wrapEmailHtml(bodyHtml!) : (body || ''),
        },
        toRecipients: recipients.map((address) => ({
          emailAddress: { address },
        })),
      };

      const graphRes = await fetch('https://graph.microsoft.com/v1.0/me/messages', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${fresh.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(draftPayload),
      });

      const json = (await graphRes.json()) as {
        id?: string;
        webLink?: string;
        error?: { message?: string };
      };
      if (!graphRes.ok) {
        throw new Error(json.error?.message || `Microsoft Graph draft errore (${graphRes.status})`);
      }

      res.json({
        ok: true,
        draftFrom: fresh.email,
        messageId: json.id,
        webLink: json.webLink,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Errore creazione bozza Microsoft 365';
      res.status(500).json({ error: message });
    }
  });

  // 6. Disconnect Account
  app.post('/api/ms-auth/logout', (req: Request, res: Response) => {
    const cookies = parseCookies(req);
    const sid = cookies[SESSION_COOKIE_NAME];
    const { email } = (req.body || {}) as { email?: string };
    if (sid && sessionStore.has(sid)) {
      const map = sessionStore.get(sid)!;
      if (email && email.trim()) {
        map.delete(email.trim().toLowerCase());
      } else {
        map.clear();
      }
    }
    res.json({ ok: true });
  });

  // 7. Standalone Local WebApp Bundle (for Windows 100% local execution via http://127.0.0.1:5678)
  interface LocalBundleFile {
    path: string;
    base64: string;
  }
  let cachedLocalBundle: LocalBundleFile[] | null = null;
  let localBundlePromise: Promise<LocalBundleFile[]> | null = null;

  async function collectBundleFiles(baseDir: string, currentDir = baseDir): Promise<LocalBundleFile[]> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    const out: LocalBundleFile[] = [];
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = path.relative(baseDir, fullPath).split(path.sep).join('/');
      if (relPosix.startsWith('assets/aistudio') || entry.name === '.DS_Store') {
        continue;
      }
      if (entry.isDirectory()) {
        const nested = await collectBundleFiles(baseDir, fullPath);
        out.push(...nested);
      } else if (entry.isFile() && !entry.name.endsWith('.map')) {
        const buf = await fs.readFile(fullPath);
        out.push({
          path: `webapp/${relPosix}`,
          base64: buf.toString('base64'),
        });
      }
    }
    return out;
  }

  async function buildOrLoadLocalBundle(): Promise<LocalBundleFile[]> {
    if (cachedLocalBundle) return cachedLocalBundle;
    if (localBundlePromise) return localBundlePromise;

    localBundlePromise = (async () => {
      const prodDist = path.join(__dirname, 'dist');
      let sourceDir = prodDist;
      let hasProdIndex = false;
      try {
        await fs.access(path.join(prodDist, 'index.html'));
        hasProdIndex = true;
      } catch {
        hasProdIndex = false;
      }

      if (!hasProdIndex || process.env.NODE_ENV !== 'production') {
        const tempOutDir = path.join(os.tmpdir(), 'pccdesk-local-webapp-dist');
        const { build: viteBuild } = await import('vite');
        await viteBuild({
          mode: 'production',
          configFile: path.join(__dirname, 'vite.config.ts'),
          logLevel: 'silent',
          build: {
            outDir: tempOutDir,
            emptyOutDir: true,
          },
        });
        sourceDir = tempOutDir;
      }

      const files = await collectBundleFiles(sourceDir);
      cachedLocalBundle = files;
      return files;
    })();

    try {
      return await localBundlePromise;
    } finally {
      localBundlePromise = null;
    }
  }

  app.get('/api/local-webapp-bundle', async (_req: Request, res: Response) => {
    try {
      const files = await buildOrLoadLocalBundle();
      res.json({ ok: true, files });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Errore generazione pacchetto web locale.';
      res.status(500).json({ ok: false, error: message });
    }
  });

  const httpServer = http.createServer(app);

  // Vite Dev Middleware or Static Production Build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PCC Desk server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
