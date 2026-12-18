import {Article} from '@jetbrains/youtrack-scripting-api/entities';

import {HAS_VOTES} from '../backend/votes/votes';

/**
 * Keeps a voted article in its own project's rating when it is moved to another project.
 *
 * The rating tab looks voted articles up by the `votedIn` project reference, which a vote sets. A
 * move does not vote, so without this rule the article would leave the old project's rating (the
 * tab checks the article's real project) and reach the new one only with its next vote.
 *
 * Runs only when the project changes on an article that has votes, and writes one reference. A move
 * runs the destination project's rules, so this fires when the article lands in a project the app
 * is attached to — the only kind that has a rating tab.
 */
export const rule = Article.onChange({
  title: 'Keep a moved article in its project\'s rating',
  guard: (ctx) => {
    const article = ctx.article;
    return article.isChanged('project') && article.extensionProperties.hasVotes === HAS_VOTES;
  },
  action: (ctx) => {
    ctx.article.extensionProperties.votedIn = ctx.article.project;
  },
  requirements: {}
});
