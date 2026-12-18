import {Article} from '@jetbrains/youtrack-scripting-api/entities';
import type {Project} from '@jetbrains/youtrack-workflow-types/workflowTypeScriptStubs';

import {HAS_VOTES} from '../votes/votes';

type FoundArticle = ReturnType<typeof Article.findById> & {};

/**
 * The articles that can rank in a project: those whose votes say they are in it.
 *
 * An indexed lookup by `votedIn` returns this project's voted articles and nothing else, so the
 * cost follows the size of one project's ranking rather than of every voted article on the
 * instance. Articles last voted on before `votedIn` existed do not carry it yet; they are found by
 * the instance-wide `hasVotes` marker with no `votedIn`, a set that only shrinks, because the next
 * vote on such an article sets its `votedIn`.
 *
 * The caller still checks each article's project: a lookup by entity reference is an index, not a
 * guarantee, and an article moved without its rule running keeps the old reference.
 */
export function rankingCandidates(project: Project): FoundArticle[] {
  const found: FoundArticle[] = [];
  const seen: Record<string, boolean> = {};
  const add = (article: FoundArticle) => {
    if (article && !seen[article.id]) {
      seen[article.id] = true;
      found.push(article);
    }
  };
  Article.findByExtensionProperties({votedIn: project}).forEach(add);
  Article.findByExtensionProperties({hasVotes: HAS_VOTES, votedIn: null}).forEach(add);
  return found;
}
