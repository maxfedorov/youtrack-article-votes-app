// Per-user article visibility, evaluated on the backend. The rating tab lists articles the caller
// may not be allowed to read, so the list has to be filtered here — a client-side filter would
// still have shipped the titles. Checks run against live Workflow API objects, and the principals
// they read are never serialized to the client.
//
// Ported from the same code in project-file-manager-app, trimmed to the article case: it already
// encodes the traps (the permission enum NAME, membership by member set rather than group name,
// failing closed on a read that throws), and re-deriving them would just re-discover them.

// Membership test by entity identity. For a group's user set this is the exact denormalized member
// set groupsService.isInAnyGroup consults, so it transparently covers the implicit all-users /
// "Registered Users" group, project teams and nested/sub-groups.
interface WFUserSet {
  has(user: unknown): boolean;
}

interface WFGroupRef {
  users?: WFUserSet;
}

interface WFUserRef {
  login?: string;
}

interface WFSet<T> {
  isEmpty(): boolean;
  forEach(cb: (item: T) => void): void;
}

/** The visibility principals an article carries (SecurityCompatible). */
export interface WFSecurable {
  permittedGroups?: WFSet<WFGroupRef>;
  permittedUsers?: WFSet<WFUserRef>;
  author?: WFUserRef;
}

/** An article: its own principals, plus the parent whose restrictions it inherits. */
export interface WFArticle extends WFSecurable {
  id?: string;
  parentArticle?: WFArticle | null;
}

/**
 * The current user (`ctx.currentUser`). `login` identifies the author and permitted-user cases;
 * group membership is tested against each group's own member set, so the object itself is passed.
 */
export interface VisibilityUser {
  login?: string;
}

// The project-scoped permission that lets a user read restricted content regardless of per-item
// visibility (admins, project leads). The scripting binding resolves the key via
// Permission.fromName(key.uppercase()), so it expects the enum NAME — not the internal
// 'youtrack.permission.read_hidden'.
const READ_HIDDEN_PERMISSION = 'READ_HIDDEN_STUFF';

/**
 * Whether the caller can read restricted content in this project. When true the caller skips
 * filtering entirely, so a privileged user sees exactly the set they would see in YouTrack.
 * `hasPermission` exists since 2025.3; guarded so an older host fails closed (no override).
 */
export function canReadHiddenContent(currentUser: VisibilityUser, project: unknown): boolean {
  try {
    const user = currentUser as {hasPermission?: (permissionKey: string, project?: unknown) => boolean};
    if (typeof user.hasPermission === 'function') {
      return user.hasPermission(READ_HIDDEN_PERMISSION, project);
    }
  } catch (e) {
    console.log('read-hidden permission check failed: ' + (e as Error).message);
  }
  return false;
}

/**
 * Whether the caller may read this project's articles at all.
 *
 * An endpoint's declared `permissions` array is satisfied by *any one* of the listed permissions, so
 * "READ_PROJECT and READ_ARTICLE" cannot be expressed there — listing both would widen the endpoint
 * instead of narrowing it. The rating tab declares READ_PROJECT, and this is the other half of the
 * requirement.
 *
 * Project-scoped first, then the global role: `hasPermission(key, project)` answers for the
 * project-level assignment, so a global-role holder must not be read as having no access. Fails
 * closed — a check that cannot run denies the ranking rather than serving it.
 */
export function canReadProjectArticles(currentUser: VisibilityUser, project: unknown): boolean {
  const user = currentUser as {hasPermission?: (permissionKey: string, project?: unknown) => boolean};
  const hasPermission = user.hasPermission;
  if (typeof hasPermission !== 'function') {
    return false;
  }
  const check = (scope?: unknown): boolean => {
    try {
      return hasPermission.call(user, 'READ_ARTICLE', scope);
    } catch (e) {
      console.log('article read permission check failed: ' + (e as Error).message);
      return false;
    }
  };
  return check(project) || check();
}

function isEmptySet<T>(set: WFSet<T> | undefined): boolean {
  try {
    return !set || set.isEmpty();
  } catch {
    return true;
  }
}

// Reads a visibility field defensively. On a YouTrack version that does not expose it, the access
// may return undefined or throw — either is treated as "not available".
function safeRead<T>(read: () => T | undefined): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

// Replicates SecurityCompatible.isPermitted: an entity restricted by permittedGroups /
// permittedUsers is readable by its author, by a listed user, or by a member of a listed group.
//
// If the fields cannot be read at all (absent on this YouTrack version), the entity is treated as
// unrestricted. Article visibility principals arrived in 2026.1; on an older host this degrades to
// "no per-article restriction is enforced" rather than to an empty rating tab.
function isPermittedByPrincipals(entity: WFSecurable, user: VisibilityUser): boolean {
  const groups = safeRead(() => entity.permittedGroups);
  const users = safeRead(() => entity.permittedUsers);
  const author = safeRead(() => entity.author);
  const groupsRestricted = !isEmptySet(groups);
  const usersRestricted = !isEmptySet(users);
  if (!groupsRestricted && !usersRestricted) {
    return true;
  }
  // The author always sees their own article.
  if (author && author.login && user.login && author.login === user.login) {
    return true;
  }
  // Explicitly permitted user, matched by stable login.
  let inUsers = false;
  if (usersRestricted && users) {
    users.forEach(u => {
      if (u && u.login && user.login && u.login === user.login) {
        inUsers = true;
      }
    });
  }
  if (inUsers) {
    return true;
  }
  // Member of a permitted group. Each group's effective member set is tested (group.users.has)
  // instead of matching by group name: this mirrors groupsService.isInAnyGroup exactly — it covers
  // the implicit all-users / "Registered Users" group, project teams and nested groups, needs no
  // locale-dependent name matching, and is version-independent. (Name-based user.isInGroup missed
  // team and implicit-group membership.)
  let inGroup = false;
  if (groupsRestricted && groups) {
    groups.forEach(g => {
      try {
        if (!inGroup && g && g.users && g.users.has(user)) {
          inGroup = true;
        }
      } catch (e) {
        console.log('group membership check failed: ' + (e as Error).message);
      }
    });
  }
  return inGroup;
}

/**
 * Whether the article is readable by the caller. Articles have no native `isVisibleTo`, so their
 * own principals are evaluated. Fails closed — an article that cannot be checked is not listed.
 */
export function isArticleVisibleToUser(article: WFSecurable, user: VisibilityUser): boolean {
  try {
    return isPermittedByPrincipals(article, user);
  } catch (e) {
    console.log('article visibility check failed: ' + (e as Error).message);
    return false;
  }
}

// Deeper than any real knowledge base nests articles. A chain that goes on past this is treated as
// unreadable rather than walked forever.
const MAX_ANCESTORS = 100;

/**
 * Whether the caller can read the article in YouTrack: its own restriction and that of every
 * ancestor must let them in, because a restricted parent hides its whole subtree even when a child
 * carries no restriction of its own. `findByExtensionProperties` applies no visibility at all, so a
 * list built from it has to make this check itself.
 *
 * Fails closed: an unreadable parent, or a chain longer than MAX_ANCESTORS, hides the article. A
 * chain that loops back on itself ends the walk — every article in the loop has been checked once.
 */
export function isArticleReadableWithAncestors(article: WFArticle, user: VisibilityUser): boolean {
  const seen: string[] = [];
  let current: WFArticle | null | undefined = article;
  for (let depth = 0; current; depth++) {
    if (depth > MAX_ANCESTORS || !isArticleVisibleToUser(current, user)) {
      return false;
    }
    const node: WFArticle = current;
    const id = safeRead(() => node.id);
    if (id) {
      if (seen.indexOf(id) >= 0) {
        return true;
      }
      seen.push(id);
    }
    try {
      current = node.parentArticle;
    } catch (e) {
      console.log('parent article check failed: ' + (e as Error).message);
      return false;
    }
  }
  return true;
}
