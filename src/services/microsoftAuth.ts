export interface M365ConnectedAccount {
  email: string;
  displayName: string;
  expiresAt: number;
}

export interface M365StatusResponse {
  configured: boolean;
  tenantId: string;
  accounts: M365ConnectedAccount[];
  currentCallbackUrl: string;
}

export async function fetchM365Status(): Promise<M365StatusResponse> {
  const res = await fetch('/api/ms-auth/status', { credentials: 'include' });
  if (!res.ok) {
    throw new Error('Impossibile verificare lo stato Microsoft 365');
  }
  return res.json();
}

export async function connectMicrosoft365Popup(
  loginHint?: string
): Promise<{ email: string; displayName: string }> {
  const query = loginHint ? `?loginHint=${encodeURIComponent(loginHint)}` : '';
  const urlRes = await fetch(`/api/ms-auth/url${query}`, { credentials: 'include' });
  const data = (await urlRes.json()) as { url?: string; error?: string; redirectUri?: string };

  if (!urlRes.ok || !data.url) {
    throw new Error(
      data.error || 'OAuth Microsoft 365 non disponibile o non configurato.'
    );
  }

  const width = 520;
  const height = 640;
  const left = Math.max(0, (window.screen.width - width) / 2);
  const top = Math.max(0, (window.screen.height - height) / 2);
  const popup = window.open(
    data.url,
    'omnia_m365_oauth',
    `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );

  if (!popup) {
    throw new Error(
      'Popup bloccato dal browser. Consenti i popup per collegare il tuo account Microsoft 365.'
    );
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', handleMsg);
      clearInterval(pollTimer);
    };

    const handleMsg = (event: MessageEvent) => {
      const payload = event.data as
        | { type?: string; email?: string; displayName?: string; error?: string }
        | undefined;
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'MS_OAUTH_SUCCESS' && payload.email) {
        settled = true;
        cleanup();
        resolve({
          email: payload.email,
          displayName: payload.displayName || payload.email,
        });
      } else if (payload.type === 'MS_OAUTH_ERROR') {
        settled = true;
        cleanup();
        reject(new Error(payload.error || 'Errore autenticazione Microsoft 365.'));
      }
    };

    window.addEventListener('message', handleMsg);

    const pollTimer = setInterval(() => {
      if (popup.closed && !settled) {
        cleanup();
        reject(new Error('Finestra di accesso Microsoft 365 chiusa prima del completamento.'));
      }
    }, 500);
  });
}

export async function disconnectMicrosoft365Account(email?: string): Promise<void> {
  await fetch('/api/ms-auth/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email }),
  });
}

export async function sendEmailViaMicrosoft365(params: {
  fromEmail?: string;
  to: string;
  subject: string;
  body: string;
  bodyHtml?: string;
}): Promise<{ ok: boolean; sentFrom: string; recipients: string[] }> {
  const res = await fetch('/api/ms-auth/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(params),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    sentFrom?: string;
    recipients?: string[];
    error?: string;
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Errore invio diretto Microsoft 365');
  }
  return {
    ok: true,
    sentFrom: json.sentFrom || params.fromEmail || '',
    recipients: json.recipients || [],
  };
}

export async function saveDraftViaMicrosoft365(params: {
  fromEmail?: string;
  to: string;
  subject: string;
  body: string;
  bodyHtml?: string;
}): Promise<{ ok: boolean; draftFrom: string; messageId?: string; webLink?: string }> {
  const res = await fetch('/api/ms-auth/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(params),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    draftFrom?: string;
    messageId?: string;
    webLink?: string;
    error?: string;
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Errore creazione bozza Microsoft 365');
  }
  return {
    ok: true,
    draftFrom: json.draftFrom || params.fromEmail || '',
    messageId: json.messageId,
    webLink: json.webLink,
  };
}
