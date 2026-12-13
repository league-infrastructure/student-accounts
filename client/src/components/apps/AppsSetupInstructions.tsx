/**
 * AppsSetupInstructions — copyable setup blocks for deploying a student app
 * (sprint 004 T007). Text comes from the pure functions in ./apps-templates.
 */

import { useState } from 'react';
import {
  NOT_ALLOWED,
  composeTemplate,
  gitPushCommands,
  removeCommand,
  saveKeyCommand,
  sshConfigBlock,
  type AppsTemplateContext,
} from './apps-templates';

export type AppsSetupInstructionsProps = AppsTemplateContext;

export default function AppsSetupInstructions(props: AppsSetupInstructionsProps) {
  const { sshHost, sshUser } = props;
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  const block = (id: string, title: string, body: string, note?: string) => (
    <div style={styles.block} data-testid={`apps-setup-${id}`}>
      <div style={styles.blockHeader}>
        <strong style={styles.blockTitle}>{title}</strong>
        <button type="button" style={styles.copyBtn} onClick={() => copy(id, body)}>
          {copied === id ? 'Copied!' : 'Copy'}
        </button>
      </div>
      {note && <p style={styles.note}>{note}</p>}
      <pre style={styles.pre}>{body}</pre>
    </div>
  );

  return (
    <div data-testid="apps-setup">
      {block('save-key', '1. Save your private key', saveKeyCommand(props))}
      {block('ssh-config', '2. Add this to ~/.ssh/config', sshConfigBlock(props))}
      {block(
        'git',
        '3. Push your project',
        gitPushCommands(props),
        'Pushing master works too. Other branches are refused.',
      )}
      {block('compose', '4. Put this compose.yaml in your project', composeTemplate(props))}

      <div style={styles.block}>
        <strong style={styles.blockTitle}>5. What is not allowed</strong>
        <ul style={styles.list}>
          {NOT_ALLOWED.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p style={styles.note} data-testid="apps-setup-remove">
          Removing an app: delete it above, or run <code>{removeCommand(props)}</code>. Host:{' '}
          <code>
            {sshUser}@{sshHost}
          </code>
        </p>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  block: {
    border: '1px solid #e2e8f0',
    borderRadius: 8,
    padding: '0.75rem 1rem',
    margin: '0.75rem 0',
    background: '#fff',
  },
  blockHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  blockTitle: { color: '#1e293b', fontSize: '0.9rem' },
  note: { color: '#64748b', fontSize: '0.82rem', margin: '0.35rem 0' },
  pre: {
    background: '#f1f5f9',
    borderRadius: 6,
    padding: '0.6rem 0.8rem',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '0.8rem',
    overflowX: 'auto',
    margin: '0.4rem 0 0',
    whiteSpace: 'pre',
  },
  list: { margin: '0.4rem 0', paddingLeft: '1.2rem', fontSize: '0.85rem', color: '#374151' },
  copyBtn: {
    fontSize: '0.8rem',
    padding: '0.1rem 0.5rem',
    border: '1px solid #cbd5e1',
    borderRadius: 4,
    background: '#f8fafc',
    cursor: 'pointer',
  },
};
