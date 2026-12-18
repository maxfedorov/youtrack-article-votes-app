import type { Article, Project } from '@jetbrains/youtrack-workflow-types/workflowTypeScriptStubs';

/**
 * App-specific extension properties for Article
 */
export type ArticleExtensionProperties = {
  votes?: string;
  voteUp?: number;
  voteDown?: number;
  hasVotes?: string;
  voteTimes?: string;
  votedIn?: Project;
};

/**
 * Extended Article with app-specific extension properties
 */
export type ExtendedArticle = Omit<Article, 'extensionProperties'> & {
  extensionProperties: ArticleExtensionProperties;
};

declare module '@jetbrains/youtrack-workflow-types/workflowTypeScriptStubs' {
  interface ExtensionPropertiesRegistry {
    Article: ArticleExtensionProperties;
  }
}

/**
 * Map of entity types to their extended versions
 * Extended types have extension properties, others are 'never'
 */
export type ExtendedProperties = {
  Issue: never;
  Project: never;
  Article: ExtendedArticle;
  User: never;
  AppGlobalStorage: never;
};