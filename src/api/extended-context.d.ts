import type { ExtendedArticle } from './extended-entities.js';

/**
 * Article context with extended entity (includes extension properties)
 */
export type ExtendedArticleCtx<T extends import('@jetbrains/youtrack-apps-tools/dx').ArticleCtx> =
  Omit<T, 'article'> & { article: ExtendedArticle };


