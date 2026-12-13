import type { CloudProviderId } from '../../types/photo';

export interface OAuthPkceConfig {
  providerId: CloudProviderId;
  authorizeEndpoint: string;
  tokenEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  extraParams?: Record<string, string>;
}

export class PopupBlockedError extends Error {
  constructor(message = 'OAuth popup was blocked by your browser. Allow popups and try again.') {
    super(message);
    this.name = 'PopupBlockedError';
  }
}

export class OAuthScopeDeniedError extends Error {
  constructor(message = 'Permission was denied during sign-in. You can retry or pick another provider.') {
    super(message);
    this.name = 'OAuthScopeDeniedError';
  }
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte !== undefined) {
      binary += String.fromCharCode(byte);
    }
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateCodeVerifier(length = 64): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes).slice(0, 128);
}

export function generateOAuthState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function generateCodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export function buildAuthorizationUrl(params: {
  authorizeEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  codeChallenge: string;
  extraParams?: Record<string, string>;
}): string {
  const url = new URL(params.authorizeEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', params.scopes.join(' '));
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  if (params.extraParams) {
    for (const [key, value] of Object.entries(params.extraParams)) {
      url.searchParams.set(key, value);
    }
  }

  return url.toString();
}

export function parseOAuthCallbackParams(
  search: string,
  expectedState: string,
): { code: string } {
  const params = new URLSearchParams(search);
  const error = params.get('error');
  if (error) {
    if (error === 'access_denied') {
      throw new OAuthScopeDeniedError();
    }
    throw new Error(params.get('error_description') ?? `OAuth error: ${error}`);
  }

  const state = params.get('state');
  if (!state || state !== expectedState) {
    throw new Error('OAuth state mismatch. Please retry sign-in.');
  }

  const code = params.get('code');
  if (!code) {
    throw new Error('Authorization code missing from OAuth callback.');
  }
  return { code };
}

export async function exchangeCodeForToken(params: {
  tokenEndpoint: string;
  clientId: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
}): Promise<{ accessToken: string; expiresAt: number }> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    code: params.code,
    code_verifier: params.codeVerifier,
  });

  const response = await fetch(params.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Token exchange failed (${response.status}): ${text || response.statusText}`);
  }

  const json = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) {
    throw new Error('OAuth token response missing access_token');
  }

  const expiresInSec = typeof json.expires_in === 'number' ? json.expires_in : 3600;
  return {
    accessToken: json.access_token,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
}

export function parseOAuthTokenCallbackHash(
  hash: string,
  expectedState: string,
): { accessToken: string; expiresAt: number } {
  const cleanHash = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(cleanHash);
  const error = params.get('error');
  if (error) {
    if (error === 'access_denied') {
      throw new OAuthScopeDeniedError();
    }
    throw new Error(params.get('error_description') ?? `OAuth error: ${error}`);
  }

  const state = params.get('state');
  if (!state || state !== expectedState) {
    throw new Error('OAuth state mismatch. Please retry sign-in.');
  }

  const accessToken = params.get('access_token');
  if (!accessToken) {
    throw new Error('Access token missing from OAuth callback.');
  }

  const expiresInSec = Number(params.get('expires_in') ?? '3600');
  return {
    accessToken,
    expiresAt: Date.now() + (Number.isFinite(expiresInSec) ? expiresInSec : 3600) * 1000,
  };
}

export async function signInWithGoogleTokenPopup(params: {
  clientId: string;
  redirectUri: string;
  scopes: string[];
}): Promise<{ accessToken: string; expiresAt: number }> {
  if (!params.clientId.trim()) {
    throw new Error(
      'Missing OAuth Client ID for google-drive. Configure VITE_GOOGLE_CLIENT_ID or enter one in Provider Settings.',
    );
  }

  const state = generateOAuthState();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('response_type', 'token');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', params.scopes.join(' '));
  url.searchParams.set('state', state);
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('prompt', 'consent');

  const width = 520;
  const height = 640;
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
  const popup = window.open(
    url.toString(),
    'swipesweep-oauth-google-drive',
    `width=${width},height=${height},left=${left},top=${top},popup=yes`,
  );

  if (!popup) {
    throw new PopupBlockedError();
  }

  return new Promise<{ accessToken: string; expiresAt: number }>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closedTimer);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }
      const payload = event.data as { type?: string; hash?: string; search?: string } | null;
      if (!payload || payload.type !== 'swipesweep-oauth-callback') {
        return;
      }
      settled = true;
      cleanup();
      try {
        popup.close();
      } catch {
        // Ignore cross-origin close errors
      }
      try {
        if (payload.hash) {
          resolve(parseOAuthTokenCallbackHash(payload.hash, state));
        } else {
          const parsedErr = new URLSearchParams(payload.search ?? '').get('error');
          if (parsedErr === 'access_denied') {
            reject(new OAuthScopeDeniedError());
          } else {
            reject(new Error(parsedErr ? `OAuth error: ${parsedErr}` : 'Missing OAuth token.'));
          }
        }
      } catch (err) {
        reject(err);
      }
    };

    const closedTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error('Sign-in window was closed before completing authorization.'));
      }
    }, 400);

    window.addEventListener('message', onMessage);
  });
}

export async function signInWithPkcePopup(
  config: OAuthPkceConfig,
): Promise<{ accessToken: string; expiresAt: number }> {
  if (!config.clientId.trim()) {
    throw new Error(
      `Missing OAuth Client ID for ${config.providerId}. Configure VITE_*_CLIENT_ID or enter one in Provider Settings.`,
    );
  }

  const verifier = generateCodeVerifier();
  const state = generateOAuthState();

  // Open the popup synchronously within the user-click gesture before async crypto.subtle work
  const width = 520;
  const height = 640;
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
  const popup = window.open(
    'about:blank',
    `swipesweep-oauth-${config.providerId}`,
    `width=${width},height=${height},left=${left},top=${top},popup=yes`,
  );

  if (!popup) {
    throw new PopupBlockedError();
  }

  let authUrl: string;
  try {
    const challenge = await generateCodeChallenge(verifier);
    authUrl = buildAuthorizationUrl({
      authorizeEndpoint: config.authorizeEndpoint,
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      scopes: config.scopes,
      state,
      codeChallenge: challenge,
      extraParams: config.extraParams,
    });
    popup.location.href = authUrl;
  } catch (err) {
    try {
      popup.close();
    } catch {
      // Ignore close failure
    }
    throw err;
  }

  const code = await new Promise<string>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closedTimer);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }
      const payload = event.data as { type?: string; search?: string } | null;
      if (!payload || payload.type !== 'swipesweep-oauth-callback') {
        return;
      }
      settled = true;
      cleanup();
      try {
        popup.close();
      } catch {
        // Ignore cross-origin close errors
      }
      try {
        const parsed = parseOAuthCallbackParams(payload.search ?? '', state);
        resolve(parsed.code);
      } catch (err) {
        reject(err);
      }
    };

    const closedTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error('Sign-in window was closed before completing authorization.'));
      }
    }, 400);

    window.addEventListener('message', onMessage);
  });

  return exchangeCodeForToken({
    tokenEndpoint: config.tokenEndpoint,
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    code,
    codeVerifier: verifier,
  });
}
