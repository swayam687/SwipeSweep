import { describe, expect, it } from 'vitest';
import { deduplicateFilename } from '../lib/import/importPhotos';
import {
  buildAuthorizationUrl,
  generateCodeChallenge,
  generateCodeVerifier,
  OAuthScopeDeniedError,
  parseOAuthCallbackParams,
  parseOAuthTokenCallbackHash,
} from '../lib/providers/pkce';
import { parseRetryAfterMs } from '../lib/providers/retry';

describe('OAuth 2.0 PKCE URL builder & provider helpers', () => {
  it('generates PKCE verifier and S256 challenge', async () => {
    const verifier = generateCodeVerifier();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier).toMatch(/^[A-Za-z0-9\-_]+$/);

    const challenge = await generateCodeChallenge(verifier);
    expect(challenge).toMatch(/^[A-Za-z0-9\-_]+$/);
    expect(challenge).not.toBe(verifier);
  });

  it('builds valid OAuth 2.0 PKCE authorization URLs for Google Drive, Dropbox, and OneDrive', () => {
    const googleUrl = new URL(
      buildAuthorizationUrl({
        authorizeEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
        clientId: 'google-client-123',
        redirectUri: 'https://swipesweep.pages.dev',
        scopes: ['https://www.googleapis.com/auth/drive.file'],
        state: 'state-1',
        codeChallenge: 'challenge-1',
      }),
    );

    expect(googleUrl.searchParams.get('response_type')).toBe('code');
    expect(googleUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(googleUrl.searchParams.get('code_challenge')).toBe('challenge-1');
    expect(googleUrl.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.file');

    const dropboxUrl = new URL(
      buildAuthorizationUrl({
        authorizeEndpoint: 'https://www.dropbox.com/oauth2/authorize',
        clientId: 'dropbox-client-123',
        redirectUri: 'https://swipesweep.pages.dev',
        scopes: ['files.content.write', 'files.content.read'],
        state: 'state-2',
        codeChallenge: 'challenge-2',
      }),
    );
    expect(dropboxUrl.searchParams.get('scope')).toBe('files.content.write files.content.read');

    const oneDriveUrl = new URL(
      buildAuthorizationUrl({
        authorizeEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        clientId: 'onedrive-client-123',
        redirectUri: 'https://swipesweep.pages.dev',
        scopes: ['Files.ReadWrite.AppFolder'],
        state: 'state-3',
        codeChallenge: 'challenge-3',
      }),
    );
    expect(oneDriveUrl.searchParams.get('scope')).toBe('Files.ReadWrite.AppFolder');
  });

  it('parses OAuth callbacks and throws OAuthScopeDeniedError on access_denied', () => {
    expect(() =>
      parseOAuthCallbackParams('?error=access_denied&state=abc', 'abc'),
    ).toThrow(OAuthScopeDeniedError);

    expect(() =>
      parseOAuthCallbackParams('?code=xyz&state=wrong', 'expected'),
    ).toThrow(/state mismatch/i);

    expect(parseOAuthCallbackParams('?code=auth-code-99&state=abc', 'abc')).toEqual({
      code: 'auth-code-99',
    });

    const tokenResult = parseOAuthTokenCallbackHash(
      '#access_token=goog-tok-1&expires_in=3600&state=xyz',
      'xyz',
    );
    expect(tokenResult.accessToken).toBe('goog-tok-1');
    expect(() =>
      parseOAuthTokenCallbackHash('#error=access_denied&state=xyz', 'xyz'),
    ).toThrow(OAuthScopeDeniedError);
  });

  it('deduplicates duplicate filenames with -1, -2 suffixes', () => {
    const existing = new Set<string>();
    expect(deduplicateFilename('IMG_001.jpg', existing)).toBe('IMG_001.jpg');
    expect(deduplicateFilename('IMG_001.jpg', existing)).toBe('IMG_001-1.jpg');
    expect(deduplicateFilename('IMG_001.jpg', existing)).toBe('IMG_001-2.jpg');
  });

  it('parses Retry-After header seconds cleanly', () => {
    expect(parseRetryAfterMs('5')).toBe(5000);
    expect(parseRetryAfterMs(null)).toBeNull();
  });
});
