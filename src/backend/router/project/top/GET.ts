import {Article} from '@jetbrains/youtrack-scripting-api/entities';
import {withPermissions} from '@jetbrains/youtrack-apps-tools/dx/runtime';

import {readTally, HAS_VOTES} from '../../../votes/votes';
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
  /** How many voted articles the caller can see in this project, before the limit. */
  total: number;
};

export type ProjectTopQuery = {
  /** How many rows to return. The widget overfetches so it can backfill unresolvable rows. */
  limit: string;
  /**
   * `desc` for the best-rated articles, `asc` for the worst-rated ones — the list readers
   * disagreed with, which is the one worth rewriting. Anything else reads as `desc`.
   */
  order?: string;
};

function handle(ctx: CtxGet<ProjectTopGETRes, ProjectTopQuery, 'project'>): void {
  // The declared READ_PROJECT below is one of two requirements; the endpoint's permissions array is
  // satisfied by any single entry, so the article read is checked here. Without it, a project reader
  // with no knowledge base access would get ratings for articles they cannot open.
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
  const ascending = ctx.request.getParameter('order') === 'asc';

  const projectKey = ctx.project.key;
  // An admin or project lead reads restricted articles anyway, so their list is not filtered.
  const readsEverything = canReadHiddenContent(ctx.currentUser, ctx.project);

  type Row = RatedArticle & {updated: number};
  const rows: Row[] = [];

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
      rows.push({
        articleId: article.id,
        up: counts.up,
        down: counts.down,
        score: counts.up - counts.down,
        updated: article.updated || 0
      });
    } catch (e) {
      // One unreadable article must not empty the whole list.
      console.log('article-votes: skipped an article while ranking: ' + (e as Error).message);
    }
  });

  // Rating first; equal ratings are broken by the number of votes on the side being ranked, then
  // by recency. Descending, a 10/0 article outranks a 20/10 one; ascending, 0/10 comes before
  // 10/20. Either way a stale tie does not outrank a fresh one.
  rows.sort((a, b) => ascending
    ? (a.score - b.score) || (b.down - a.down) || (b.updated - a.updated)
    : (b.score - a.score) || (b.up - a.up) || (b.updated - a.updated));

  ctx.response.json({
    total: rows.length,
    articles: rows.slice(0, limit).map(row => ({
      articleId: row.articleId,
      up: row.up,
      down: row.down,
      score: row.score
    }))
  });
}

export default withPermissions(handle, ['READ_PROJECT']);

export type Handle = typeof handle;
