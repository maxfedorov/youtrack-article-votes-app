import {withPermissions} from '@jetbrains/youtrack-apps-tools/dx/runtime';

import {applyVote, applyVoteTime, dayOf, isVoteInput, readVotes, readVoteTimes, stateOf, voterId, writeVotes} from '../../../votes/votes';

/**
 * @zod-to-schema
 */
export type ArticleVotePOSTReq = {
  /** `1` upvote, `-1` downvote, `0` withdraw whatever is currently held. */
  vote: number;
};

// The state after the vote was applied — the same shape the GET returns, so the widget has one way
// to read a response.
/**
 * @zod-to-schema
 */
export type ArticleVotePOSTRes = {
  up: number;
  down: number;
  score: number;
  myVote: number;
  canVote: boolean;
};

function handle(ctx: CtxPost<ArticleVotePOSTReq, ArticleVotePOSTRes, never, 'article'>): void {
  // The vote is keyed by the voter, so casting, switching and withdrawing are all one assignment
  // and the same vote can never be counted twice. See src/backend/votes/votes.ts.
  const ringId = voterId(ctx.currentUser);
  if (!ringId) {
    ctx.response.code = 403;
    ctx.response.text('Sign in to vote.');
    return;
  }

  // A body that is not JSON at all makes ctx.request.json() throw, which the platform reports as a
  // 500. A bad request from a caller is not a server fault, so answer 400 like any other bad vote.
  let vote: unknown;
  try {
    const body = ctx.request.json();
    vote = body ? body.vote : undefined;
  } catch {
    vote = undefined;
  }
  if (!isVoteInput(vote)) {
    ctx.response.code = 400;
    ctx.response.text('vote must be 1, -1 or 0.');
    return;
  }

  const props = ctx.article.extensionProperties;
  const before = readVotes(props);
  const times = applyVoteTime(readVoteTimes(props), before, ringId, vote, dayOf(Date.now()));
  const counts = writeVotes(props, applyVote(before, ringId, vote), times, ctx.article.project);

  // Counts, not voters. YouTrack stamps every app log line with the caller, so an administrator
  // reading the app log can still infer who voted; what this line must not do is put a voter in a
  // record anyone else can reach.
  console.log('article-votes: ' + ctx.article.id + ' now ' + counts.up + ' up / ' + counts.down + ' down');

  ctx.response.json(stateOf(counts, vote, true));
}

export default withPermissions(handle, ['READ_ARTICLE']);

export type Handle = typeof handle;
