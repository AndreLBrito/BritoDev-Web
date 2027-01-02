import type { Network } from '../plan';
import { scheduleInstant } from './youtube-data';
import { destination, effective, type Kind, type Post, type Workspace } from './workspace';

export interface QueueJob {
  id: string;
  post: string;
  channel: string;
  title: string;
  state: string;
  publishAt?: string;
  updated: string;
  videoId?: string;
  captions: boolean;
  scheduled: boolean;
  timezone?: string;
  editable: boolean;
}

const queueReasons = {
  permission_required: 'attentionPermission',
  late: 'attentionLate',
  failed: 'attentionFailure',
  unconfirmed: 'attentionUnconfirmed',
  expired: 'attentionMediaExpired',
  destination_unavailable: 'attentionDestination',
  approval_required: 'attentionApproval',
} as const;

type AttentionReason = (typeof queueReasons)[keyof typeof queueReasons] | 'attentionMedia';

interface Attention {
  key: string;
  title: string;
  profile?: string;
  network: Network;
  reason: AttentionReason;
  at: string;
  post?: Post;
  job?: QueueJob;
}

export function publicationAttention(
  workspace: Workspace,
  jobs: readonly QueueJob[],
  unavailable: ReadonlyMap<string, ReadonlySet<Kind>>,
  zone: string,
  now: number,
): Attention[] {
  const result: Attention[] = [];
  const posts = new Map(workspace.posts.map((post) => [post.id, post]));
  const profiles = new Map(workspace.profiles.map((profile) => [profile.id, profile]));
  const queuePosts = new Set(jobs.map((job) => job.post));

  for (const job of jobs) {
    const reason = queueReasons[job.state as keyof typeof queueReasons];
    if (!Object.hasOwn(queueReasons, job.state)) continue;
    const post = posts.get(job.post);
    const profile = post && profiles.get(post.profile);
    result.push({
      key: job.id,
      title: job.title,
      profile: profile?.name,
      network: 'YouTube',
      reason,
      at: job.updated,
      post,
      job,
    });
  }

  for (const post of workspace.posts) {
    const profile = profiles.get(post.profile);
    if (profile?.archived) continue;
    for (const network of Object.keys(post.plan.redes) as Network[]) {
      if (network === 'YouTube' && queuePosts.has(post.id)) continue;
      const state = post.states[network];
      if (state === 'sent' || state === 'scheduled' || state === 'published') continue;
      const fields = effective(post, profile, network);
      let reason: AttentionReason | undefined;
      if (state === 'unconfirmed') reason = 'attentionUnconfirmed';
      else if (state === 'failed') reason = 'attentionFailure';
      else if (!destination(post, profile, network)) reason = 'attentionDestination';
      else if (unavailable.get(post.id)?.size) reason = 'attentionMedia';
      else if (state === 'planned' && scheduleInstant(fields.data, profile?.timezone || zone) < now)
        reason = 'attentionLate';
      if (reason)
        result.push({
          key: post.id + ':' + network,
          title: fields.titulo || post.files.video,
          profile: profile?.name,
          network,
          reason,
          at: post.updated,
          post,
        });
    }
  }
  return result.sort((a, b) => b.at.localeCompare(a.at));
}

export async function readQueueJobs(signal?: AbortSignal): Promise<QueueJob[]> {
  const response = await fetch('/api/youtube/jobs/', { redirect: 'error', signal });
  if (!response.ok) throw Error('API ' + response.status);
  return await response.json();
}

export function publicationDiagnostic(
  post: string,
  events: readonly Workspace['events'][number][],
  jobs: readonly QueueJob[],
) {
  const timeline = events
    .filter((event) => event.post === post && Number.isFinite(Date.parse(event.at)))
    .slice(0, 40)
    .map(({ network, stage, at }) => ({ network, stage, at: new Date(at).toISOString() }));
  const queue = jobs
    .filter((job) => job.post === post && Number.isFinite(Date.parse(job.updated)))
    .map(({ id, state, updated }) => ({ id, state, at: new Date(updated).toISOString() }));
  return JSON.stringify({ publication: post, timeline, queue }, null, 2);
}
