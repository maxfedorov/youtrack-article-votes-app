import {Article} from '@jetbrains/youtrack-scripting-api/entities';
import {withPermissions} from '@jetbrains/youtrack-apps-tools/dx/runtime';

import {dayOf, rankOrderOf, rankRows, readTally, readVotes, readVoteTimes, trendOf, HAS_VOTES} from '../../../votes/votes';
import {canReadHiddenContent, canReadProjectArticles, isArticleVisibleToUser} from '../../../utils/visibility';

// One row of the rating list. Nothing but an ID and numbers leaves the backend.
/**
 * @zod-to-schema
 */
export type RatedArticle = {
  articleId: string;
  up: number;
  down: number;
  score: number;
};

/**
 * @zod-to-schema
 */
export type ProjectTopGETRes = {
  /** Already filtered to what the caller may read, and already ranked. */
  articles: RatedArticle[];
  /** How many voted articles the caller can see in this project, before paging. */
  total: number;
};

export type ProjectTopQuery = {
  /** How many rows to return: one page of the table. */
  limit: string;
  /** How many ranked rows to skip, so the table can open any page of the ranking. */
  offset?: string;
  /**
   * `desc` for the best-rated articles, `asc` for the worst-rated ones — the list readers
   * disagreed with, which is the one worth rewriting — and `votes` for the most-voted ones, whatever
   * the verdict: the articles people actually read. `trending` ranks by recent votes and lists only
   * the articles whose recent votes add up to a positive score. Anything else reads as `desc`.
   */
  order?: string;
};

function handle(ctx: CtxGet<ProjectTopGETRes, ProjectTopQuery, 'project'>): void {
  // The platform has already checked READ_ARTICLE in this project (declared below). This repeats it
  // against the project and the global role explicitly, so a change to how the declared list is
  // evaluated can never hand the ranking to someone who cannot open the articles it ranks.
  if (!canReadProjectArticles(ctx.currentUser, ctx.project)) {
    ctx.response.code = 403;
    ctx.response.text('You need permission to read this project\'s articles.');
    return;
  }

  // Module-scope declarations are stripped by the router bundler, so everything lives inline.
  const defaultLimit = 30;
  const maxLimit = 100;
  const asked = parseInt(ctx.request.getParameter('limit') || '', 10);
  const limit = Math.min(asked > 0 ? asked : defaultLimit, maxLimit);
  const skipped = parseInt(ctx.request.getParameter('offset') || '', 10);
  const offset = skipped > 0 ? skipped : 0;

  const order = rankOrderOf(ctx.request.getParameter('order'));
  const trending = order === 'trending';
  const today = dayOf(Date.now());

  const projectKey = ctx.project.key;
  // An admin or project lead reads restricted articles anyway, so their list is not filtered.
  const readsEverything = canReadHiddenContent(ctx.currentUser, ctx.project);

  const rows: (RatedArticle & {updated: number; trend?: number})[] = [];

  // Indexed lookup of the voted articles instance-wide, then narrowed to this project — cheaper
  // than walking every article the project has, since only voted ones can ever rank.
  Article.findByExtensionProperties({hasVotes: HAS_VOTES}).forEach(article => {
    try {
      if (article.project.key !== projectKey) {
        return;
      }
      if (!readsEverything && !isArticleVisibleToUser(article, ctx.currentUser)) {
        return;
      }
      const counts = readTally(article.extensionProperties);
      if (counts.up + counts.down === 0) {
        return;
      }
      // Only Trending needs the vote map and its dates; the other orders read two numbers.
      const trend = trending
        ? trendOf(readVotes(article.extensionProperties), readVoteTimes(article.extensionProperties), today)
        : undefined;
      if (trending && (trend ?? 0) <= 0) {
        return;
      }
      rows.push({
        articleId: article.id,
        up: counts.up,
        down: counts.down,
        score: counts.up - counts.down,
        updated: article.updated || 0,
        trend
      });
    } catch (e) {
      // One unreadable article must not empty the whole list.
      console.log('article-votes: skipped an article while ranking: ' + (e as Error).message);
    }
  });

  rankRows(rows, order);

  ctx.response.json({
    total: rows.length,
    articles: rows.slice(offset, offset + limit).map(row => ({
      articleId: row.articleId,
      up: row.up,
      down: row.down,
      score: row.score
    }))
  });
}

// READ_ARTICLE, not READ_PROJECT: READ_PROJECT is "Read Project Full", which ordinary members
// (Contributor and similar roles) do not hold, so it made the ranking admin-only. Whoever can read
// the knowledge base can see how it is rated.
export default withPermissions(handle, ['READ_ARTICLE']);

export type Handle = typeof handle;
