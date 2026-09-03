import {withPermissions} from '@jetbrains/youtrack-apps-tools/dx/runtime';

import {myVoteOf, readTally, readVotes, stateOf, voterId} from '../../../votes/votes';

// The vote state of the current article. Counts only — the widget never learns who voted, because
// the point of a rating is that it stands on its own.
/**
 * @zod-to-schema
 */
export type ArticleVotesGETRes = {
  up: number;
  down: number;
  /** `up - down`, so the client never has to agree with the server on the formula. */
  score: number;
  /** The caller's own vote: `1`, `-1`, or `0` when they have not voted. */
  myVote: number;
  /** `false` for an anonymous reader, whose arrows are rendered disabled. */
  canVote: boolean;
};

function handle(ctx: CtxGet<ArticleVotesGETRes, never, 'article'>): void {
  const props = ctx.article.extensionProperties;
  const map = readVotes(props);
  const ringId = voterId(ctx.currentUser);

  ctx.response.json(stateOf(readTally(props, map), myVoteOf(map, ringId), !!ringId));
}

export default withPermissions(handle, ['READ_ARTICLE']);

export type Handle = typeof handle;
