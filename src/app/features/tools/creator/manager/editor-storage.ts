import type { Network } from '../plan';
import { restoreEditorPost, type Post } from './workspace';

export const editorSections = ['editorContent', 'editorMedia', 'editorPublish'] as const;
export type EditorSection = (typeof editorSections)[number];

interface EditorDraft {
  post: Post;
  baseline: string;
  open: boolean;
  network?: Network;
  section?: EditorSection;
}

const key = (account: string) => 'schizosync.editor-draft.v1:' + account;

export function readEditorDraft(account: string): EditorDraft | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(key(account)) || 'null');
    if (typeof value?.baseline !== 'string' || typeof value?.open !== 'boolean') return;
    const post = restoreEditorPost(value.post);
    const network = Object.keys(post.plan.redes).find((name) => name === value.network) as
      Network | undefined;
    const section = editorSections.find((name) => name === value.section);
    return { post, baseline: value.baseline, open: value.open, network, section };
  } catch {
    return;
  }
}

export function writeEditorDraft(account: string, draft: EditorDraft) {
  try {
    sessionStorage.setItem(key(account), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function removeEditorDraft(account: string, postId: string) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key(account)) || 'null');
    if (saved?.post?.id === postId) sessionStorage.removeItem(key(account));
  } catch {
    /* Storage is unavailable. */
  }
}
