import {withPermissions} from '@jetbrains/youtrack-apps-tools/dx/runtime';

import {rankingCandidates} from '../../../ranking/candidates';
import {dayOf, rankOrderOf, rankRows, readTally, readVotes, readVoteTimes, trendOf} from '../../../votes/votes';
import {canReadHiddenContent, canReadProjectArticles, isArticleReadableWithAncestors} from '../../../utils/visibility';

// One row of the rating list: everything the table shows, so a page is one request. Every row has
// passed the same visibility check YouTrack applies to opening the article, so its title is
// something the caller can already read.
/**
 * @zod-to-schema
 */
export type RatedArticle = {
  /** The readable ID, such as `KB-A-12`. */
  articleId: string;
  summary: string;
  /** The article's address as YouTrack builds it, context path included. */
  url: string;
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
  /** How many voted articles the caller can read in this project, before paging. */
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

  // Only voted articles can rank, and they are looked up by project — see rankingCandidates.
  rankingCandidates(ctx.project).forEach(article => {
    try {
      if (article.project.key !== projectKey) {
        return;
      }
      // The lookup applies no visibility. A restricted parent hides its whole subtree, so the
      // article's own restriction is not enough: every ancestor is checked too.
      if (!readsEverything && !isArticleReadableWithAncestors(article, ctx.currentUser, ctx.project)) {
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
        summary: article.summary || article.id,
        url: article.url,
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
      summary: row.summary,
      url: row.url,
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
