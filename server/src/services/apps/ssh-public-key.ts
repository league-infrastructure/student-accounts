/**
 * SSH public-key handling for student deploy keys (sprint 004 T005).
 * Pure, `node:crypto` only. The fingerprint format must stay byte-identical to
 * `fingerprint()` in the apps server ("SHA256:" + base64 sha256 of the blob,
 * no padding).
 */
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';

export class InvalidPublicKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPublicKeyError';
  }
}

export interface ParsedPublicKey {
  keyType: 'ssh-ed25519' | 'ssh-rsa';
  base64: string;
  bits: number | null;
  comment: string;
  fingerprint: string;
}

const MIN_RSA_BITS = 3072;
const TYPE_HELP = 'Use an ed25519 key (recommended) or an RSA key of at least 3072 bits.';

/** "SHA256:<base64 of sha256(blob)>" without `=` padding. */
export function fingerprintOf(base64: string): string {
  const digest = createHash('sha256').update(Buffer.from(base64, 'base64')).digest('base64');
  return 'SHA256:' + digest.replace(/=+$/, '');
}

function readString(buf: Buffer, offset: number): { value: Buffer; next: number } {
  if (offset + 4 > buf.length) throw new InvalidPublicKeyError('That does not look like a valid public key.');
  const len = buf.readUInt32BE(offset);
  const end = offset + 4 + len;
  if (end > buf.length) throw new InvalidPublicKeyError('That does not look like a valid public key.');
  return { value: buf.subarray(offset + 4, end), next: end };
}

/** Bit length of an unsigned big-endian integer (mpint), ignoring leading zeros. */
function mpintBits(value: Buffer): number {
  let i = 0;
  while (i < value.length && value[i] === 0) i++;
  if (i === value.length) return 0;
  return (value.length - i - 1) * 8 + (32 - Math.clz32(value[i]));
}

export function parsePublicKey(text: string): ParsedPublicKey {
  const line = String(text ?? '').trim().split(/\r?\n/)[0]?.trim() ?? '';
  const parts = line.split(/\s+/);
  if (parts.length < 2 || !parts[0] || !parts[1]) {
    throw new InvalidPublicKeyError(
      'That does not look like a public key. It should look like "ssh-ed25519 AAAA... comment".',
    );
  }
  const [declared, base64] = parts;
  const comment = parts.slice(2).join(' ');

  if (declared !== 'ssh-ed25519' && declared !== 'ssh-rsa') {
    if (declared === 'ssh-dss' || declared.startsWith('ecdsa-') || declared.startsWith('sk-') || declared.includes('cert')) {
      throw new InvalidPublicKeyError(`Keys of type ${declared} are not supported. ${TYPE_HELP}`);
    }
    throw new InvalidPublicKeyError(
      `That does not look like a supported public key. ${TYPE_HELP} (RSA keys must be at least 3072 bits; ed25519 is recommended.)`,
    );
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new InvalidPublicKeyError('That does not look like a valid public key.');
  }
  const blob = Buffer.from(base64, 'base64');

  const typeField = readString(blob, 0);
  if (typeField.value.toString('utf8') !== declared) {
    throw new InvalidPublicKeyError('The key type does not match the key data.');
  }

  let bits: number | null = null;
  if (declared === 'ssh-ed25519') {
    const key = readString(blob, typeField.next);
    if (key.value.length !== 32 || key.next !== blob.length) {
      throw new InvalidPublicKeyError('That ed25519 key is malformed.');
    }
  } else {
    const e = readString(blob, typeField.next);
    const n = readString(blob, e.next);
    if (n.next !== blob.length) throw new InvalidPublicKeyError('That RSA key is malformed.');
    bits = mpintBits(n.value);
    if (bits < MIN_RSA_BITS) {
      throw new InvalidPublicKeyError(
        `RSA keys must be at least ${MIN_RSA_BITS} bits; ed25519 is recommended.`,
      );
    }
  }

  return { keyType: declared, base64, bits, comment, fingerprint: fingerprintOf(base64) };
}

function sshString(data: Buffer | string): Buffer {
  const b = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(b.length);
  return Buffer.concat([len, b]);
}

function uint32(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

/** Generate an ed25519 pair; the private key is an unencrypted openssh-key-v1 PEM. */
export function generateEd25519KeyPair(comment: string): { publicKey: string; privateKeyOpenSsh: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x as string, 'base64url');
  const seed = Buffer.from(privateKey.export({ format: 'jwk' }).d as string, 'base64url');

  const pubBlob = Buffer.concat([sshString('ssh-ed25519'), sshString(pub)]);
  const check = randomBytes(4);
  let priv = Buffer.concat([
    check,
    check,
    sshString('ssh-ed25519'),
    sshString(pub),
    sshString(Buffer.concat([seed, pub])),
    sshString(comment),
  ]);
  const pad = (8 - (priv.length % 8)) % 8;
  const padding = Buffer.alloc(pad);
  for (let i = 0; i < pad; i++) padding[i] = i + 1;
  priv = Buffer.concat([priv, padding]);

  const body = Buffer.concat([
    Buffer.from('openssh-key-v1\0', 'binary'),
    sshString('none'),
    sshString('none'),
    sshString(''),
    uint32(1),
    sshString(pubBlob),
    sshString(priv),
  ]);
  const lines = body.toString('base64').match(/.{1,70}/g) ?? [];
  const privateKeyOpenSsh =
    '-----BEGIN OPENSSH PRIVATE KEY-----\n' + lines.join('\n') + '\n-----END OPENSSH PRIVATE KEY-----\n';
  return {
    publicKey: `ssh-ed25519 ${pubBlob.toString('base64')} ${comment}`,
    privateKeyOpenSsh,
  };
}
