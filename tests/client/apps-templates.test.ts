import { describe, it, expect } from 'vitest';
import {
  composeTemplate,
  gitPushCommands,
  removeCommand,
  saveKeyCommand,
  sshConfigBlock,
} from '../../client/src/components/apps/apps-templates';

const ctx = { sshHost: 'apps.example.org', sshUser: 'deploy', baseDomain: 'apps.example.org', appName: 'cool-app' };

describe('apps templates', () => {
  it('snapshots each template', () => {
    expect(saveKeyCommand(ctx)).toMatchSnapshot('save-key');
    expect(sshConfigBlock(ctx)).toMatchSnapshot('ssh-config');
    expect(gitPushCommands(ctx)).toMatchSnapshot('git');
    expect(composeTemplate(ctx)).toMatchSnapshot('compose');
    expect(removeCommand(ctx)).toMatchSnapshot('remove');
  });

  it('compose satisfies the hosting rules', () => {
    const y = composeTemplate(ctx);
    for (const needle of [
      'mem_limit: 512m',
      'cpus: 1',
      'restart: unless-stopped',
      'networks: [caddy]',
      'apps.owner: ${APPS_OWNER:?Set APPS_OWNER}',
      'apps.domain: cool-app.apps.example.org',
      'caddy: cool-app.apps.example.org',
      'caddy.reverse_proxy: "{{upstreams 8080}}"',
      'external: true',
    ]) {
      expect(y).toContain(needle);
    }
    expect(y).not.toMatch(/ports:|privileged|volumes:/);
  });

  it('uses the placeholder app name when none is given', () => {
    expect(gitPushCommands({ ...ctx, appName: undefined })).toContain('deploy@apps.example.org:my-app');
  });
});
