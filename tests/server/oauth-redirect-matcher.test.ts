import { describe, it, expect, afterEach } from 'vitest';
import { matchesRedirectUri } from '../../server/src/services/oauth/redirect-matcher';

const none: string[] = [];
afterEach(() => {
  delete process.env.OAUTH_TRUSTED_REDIRECT_DOMAINS;
  delete process.env.OAUTH_ALLOW_LOOPBACK_REDIRECTS;
});

describe('league-domain rule (no registered URIs)', () => {
  it.each([
    'https://jointheleague.org/cb',
    'https://app.jointheleague.org/auth/callback',
    'https://a.b.jointheleague.org:8443/x?y=1',
    'https://jtlapp.net/cb',
    'https://minecraft.jtlapp.net/cb',
    'https://jtlapp.org/cb',
    'https://x.jtlapp.org/cb',
    'https://APP.JointheLeague.ORG/cb',
  ])('accepts %s', (u) => expect(matchesRedirectUri(none, u)).toBe(true));

  it.each([
    'https://jointheleague.org.evil.com/cb',
    'https://evil-jtlapp.net/cb',
    'https://eviljointheleague.org/cb',
    'https://evil.com/jointheleague.org',
    'https://evil.com/?r=https://jointheleague.org',
    'https://jointheleague.org@evil.com/cb',
    'https://user:pw@jointheleague.org/cb',
    'https://jointheleague.org.evil.com@jointheleague.org/cb#frag',
    'http://jointheleague.org/cb',
    'ftp://jointheleague.org/cb',
    'javascript://jointheleague.org/%0aalert(1)',
    'https://jtlapp.com/cb',
    'jointheleague.org/cb',
    '',
    'not a url',
  ])('rejects %s', (u) => expect(matchesRedirectUri(none, u)).toBe(false));

  it('is configurable via OAUTH_TRUSTED_REDIRECT_DOMAINS', () => {
    process.env.OAUTH_TRUSTED_REDIRECT_DOMAINS = 'example.edu, .other.org';
    expect(matchesRedirectUri(none, 'https://a.example.edu/cb')).toBe(true);
    expect(matchesRedirectUri(none, 'https://other.org/cb')).toBe(true);
    expect(matchesRedirectUri(none, 'https://jointheleague.org/cb')).toBe(false);
    expect(matchesRedirectUri(none, 'https://badexample.edu/cb')).toBe(false);
  });
});

describe('loopback rule for every client', () => {
  it.each([
    'http://localhost:3000/anything',
    'http://localhost/cb',
    'https://localhost:8443/cb',
    'http://127.0.0.1:5555/a/b?c=d',
    'http://[::1]:9000/cb',
  ])('accepts %s', (u) => expect(matchesRedirectUri(none, u)).toBe(true));

  it.each([
    'http://localhostfake.com/cb',
    'http://localhost.evil.com/cb',
    'http://127.0.0.1.evil.com/cb',
    'http://localhost@evil.com/cb',
    'ftp://localhost/cb',
    'http://localhost:3000/cb#x',
    'http://128.0.0.1/cb',
  ])('rejects %s', (u) => expect(matchesRedirectUri(none, u)).toBe(false));

  it('can be disabled with OAUTH_ALLOW_LOOPBACK_REDIRECTS=0', () => {
    process.env.OAUTH_ALLOW_LOOPBACK_REDIRECTS = '0';
    expect(matchesRedirectUri(none, 'http://localhost:3000/x')).toBe(false);
    // Registered loopback rule still works.
    expect(matchesRedirectUri(['http://localhost:8080/cb'], 'http://localhost:5555/cb')).toBe(true);
  });
});

describe('existing rules unchanged', () => {
  it('exact match on registered', () => {
    expect(matchesRedirectUri(['https://myapp.example.com/cb'], 'https://myapp.example.com/cb')).toBe(true);
  });
  it('non-loopback port mismatch rejected', () => {
    expect(matchesRedirectUri(['https://myapp.example.com/cb'], 'https://myapp.example.com:8443/cb')).toBe(false);
  });
  it('unregistered external host rejected', () => {
    expect(matchesRedirectUri(['https://myapp.example.com/cb'], 'https://other.example.com/cb')).toBe(false);
  });
});
