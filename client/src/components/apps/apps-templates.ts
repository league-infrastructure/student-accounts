/**
 * Pure template functions for the student Apps setup instructions
 * (sprint 004 T007). No React here so the text can be snapshot-tested.
 */

export const DEFAULT_KEY_FILENAME = 'league-apps_ed25519';
export const PLACEHOLDER_APP = 'my-app';

export interface AppsTemplateContext {
  sshHost: string;
  sshUser: string;
  baseDomain: string;
  appName?: string;
  keyFilename?: string;
}

function ctx(c: AppsTemplateContext) {
  return {
    ...c,
    app: c.appName || PLACEHOLDER_APP,
    key: c.keyFilename || DEFAULT_KEY_FILENAME,
  };
}

export function saveKeyCommand(c: AppsTemplateContext): string {
  const { key } = ctx(c);
  return `mkdir -p ~/.ssh && mv ~/Downloads/${key} ~/.ssh/ && chmod 600 ~/.ssh/${key}`;
}

export function sshConfigBlock(c: AppsTemplateContext): string {
  const { sshHost, sshUser, key } = ctx(c);
  return [
    `Host ${sshHost}`,
    `  User ${sshUser}`,
    `  IdentityFile ~/.ssh/${key}`,
    `  IdentitiesOnly yes`,
  ].join('\n');
}

export function gitPushCommands(c: AppsTemplateContext): string {
  const { sshHost, sshUser, app } = ctx(c);
  return [`git remote add apps ${sshUser}@${sshHost}:${app}`, `git push apps main`].join('\n');
}

export function composeTemplate(c: AppsTemplateContext): string {
  const { baseDomain, app } = ctx(c);
  const domain = `${app}.${baseDomain}`;
  return [
    'services:',
    '  web:',
    '    build: .',
    '    restart: unless-stopped',
    '    networks: [caddy]',
    '    mem_limit: 512m',
    '    cpus: 1',
    '    labels:',
    '      apps.owner: ${APPS_OWNER:?Set APPS_OWNER}',
    `      apps.domain: ${domain}`,
    `      caddy: ${domain}`,
    '      caddy.reverse_proxy: "{{upstreams 8080}}"',
    '',
    'networks:',
    '  caddy:',
    '    external: true',
    '',
  ].join('\n');
}

export function removeCommand(c: AppsTemplateContext): string {
  const { sshHost, sshUser, app } = ctx(c);
  return `ssh ${sshUser}@${sshHost} remove ${app}`;
}

export const NOT_ALLOWED: readonly string[] = [
  'Publishing ports (no `ports:` entries) — Caddy reaches your app on port 8080 inside the network.',
  'Bind mounts of host folders (no `./data:/data` style volumes of host paths).',
  'Privileged containers or extra capabilities.',
  'Domains other than your app name under the apps domain.',
];
