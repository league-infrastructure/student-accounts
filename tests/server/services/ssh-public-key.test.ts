import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import {
  parsePublicKey,
  fingerprintOf,
  generateEd25519KeyPair,
  InvalidPublicKeyError,
} from '../../../server/src/services/apps/ssh-public-key.js';

function str(b: Buffer | string): Buffer {
  const d = typeof b === 'string' ? Buffer.from(b) : b;
  const l = Buffer.alloc(4);
  l.writeUInt32BE(d.length);
  return Buffer.concat([l, d]);
}

function rsaKey(bits: number, embeddedType = 'ssh-rsa'): string {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: bits });
  const jwk = publicKey.export({ format: 'jwk' });
  const n = Buffer.concat([Buffer.from([0]), Buffer.from(jwk.n as string, 'base64url')]);
  const e = Buffer.from(jwk.e as string, 'base64url');
  const blob = Buffer.concat([str(embeddedType), str(e), str(n)]);
  return `ssh-rsa ${blob.toString('base64')} rsa@test`;
}

describe('fingerprintOf', () => {
  it('matches the apps-server test vector', () => {
    expect(fingerprintOf('YWJj')).toBe('SHA256:ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0');
  });
});

describe('parsePublicKey', () => {
  it('accepts ed25519 and preserves the comment', () => {
    const { publicKey } = generateEd25519KeyPair('me@laptop');
    const p = parsePublicKey(publicKey + '\nsecond line ignored');
    expect(p.keyType).toBe('ssh-ed25519');
    expect(p.comment).toBe('me@laptop');
    expect(p.bits).toBeNull();
    expect(p.fingerprint).toBe(fingerprintOf(p.base64));
  });

  it('accepts RSA 3072', () => {
    const p = parsePublicKey(rsaKey(3072));
    expect(p.keyType).toBe('ssh-rsa');
    expect(p.bits).toBe(3072);
  });

  it('rejects RSA 2048', () => {
    expect(() => parsePublicKey(rsaKey(2048))).toThrow(/at least 3072/);
  });

  it('rejects ecdsa', () => {
    expect(() => parsePublicKey('ecdsa-sha2-nistp256 AAAAE2VjZHNh comment')).toThrow(InvalidPublicKeyError);
  });

  it('rejects a type mismatch', () => {
    const { publicKey } = generateEd25519KeyPair('x');
    const b64 = publicKey.split(' ')[1];
    expect(() => parsePublicKey(`ssh-rsa ${b64}`)).toThrow(/does not match/);
  });

  it('rejects garbage', () => {
    expect(() => parsePublicKey('')).toThrow(InvalidPublicKeyError);
    expect(() => parsePublicKey('hello world')).toThrow(InvalidPublicKeyError);
    expect(() => parsePublicKey('ssh-ed25519 !!!notbase64')).toThrow(InvalidPublicKeyError);
    expect(() => parsePublicKey('ssh-ed25519 AAAA')).toThrow(InvalidPublicKeyError);
  });
});

describe('generateEd25519KeyPair', () => {
  it('produces a public key that parses and a well-formed PEM', () => {
    const pair = generateEd25519KeyPair('stu@apps.example');
    expect(parsePublicKey(pair.publicKey).comment).toBe('stu@apps.example');
    expect(pair.privateKeyOpenSsh.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----\n')).toBe(true);
    expect(pair.privateKeyOpenSsh.endsWith('-----END OPENSSH PRIVATE KEY-----\n')).toBe(true);
    const lines = pair.privateKeyOpenSsh.split('\n').slice(1, -2);
    expect(lines.every((l) => l.length <= 70)).toBe(true);
  });

  const hasKeygen = spawnSync('ssh-keygen', ['-?']).error === undefined;
  it.skipIf(!hasKeygen)('private key round-trips through ssh-keygen -y', () => {
    const pair = generateEd25519KeyPair('rt@test');
    const dir = mkdtempSync(path.join(tmpdir(), 'sshkey-'));
    try {
      const f = path.join(dir, 'id');
      writeFileSync(f, pair.privateKeyOpenSsh, { mode: 0o600 });
      const out = spawnSync('ssh-keygen', ['-y', '-f', f], { encoding: 'utf8' });
      expect(out.status).toBe(0);
      const got = out.stdout.trim().split(/\s+/);
      const want = pair.publicKey.split(/\s+/);
      expect(got[0]).toBe(want[0]);
      expect(got[1]).toBe(want[1]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
