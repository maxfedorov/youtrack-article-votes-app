// Run with: npm test
// The Workflow API objects are faked structurally — the point of these tests is that the filter
// keeps its guarantees against sets that are empty, absent, hostile or missing entirely.

import assert from 'node:assert/strict';

import {run, test} from '../tests/harness';
import {canReadHiddenContent, canReadProjectArticles, isArticleReadableWithAncestors, isArticleVisibleToUser} from './visibility';
import type {VisibilityUser, WFArticle, WFSecurable} from './visibility';

type Fake = Record<string, unknown>;

function wfSet<T>(items: T[]): Fake {
  return {
    isEmpty: () => items.length === 0,
    forEach: (cb: (item: T) => void) => items.forEach(cb)
  };
}

const brokenSet: Fake = {
  isEmpty: () => {
    throw new Error('not available on this version');
  },
  forEach: () => {
    throw new Error('not available on this version');
  }
};

/** A group whose member set answers for exactly the given users. */
function group(...members: VisibilityUser[]): Fake {
  return {users: {has: (u: unknown) => members.indexOf(u as VisibilityUser) >= 0}};
}

const brokenGroup: Fake = {
  users: {
    has: () => {
      throw new Error('membership lookup failed');
    }
  }
};

function article(props: Fake): WFSecurable {
  return props as unknown as WFSecurable;
}

/** An article whose visibility fields throw on access, as on a host that lacks them. */
function articleWithUnreadableFields(): WFSecurable {
  const obj = {};
  ['permittedGroups', 'permittedUsers', 'author'].forEach(name => {
    Object.defineProperty(obj, name, {
      get() {
        throw new Error('no such field');
      }
    });
  });
  return obj as WFSecurable;
}

const alice: VisibilityUser = {login: 'alice'};
const bob: VisibilityUser = {login: 'bob'};

const PROJECT = {key: 'DEMO'};

/** A user whose permissions are exactly `keys`, in any project. */
function withPermissions(login: string, ...keys: string[]): VisibilityUser {
  return {login, hasPermission: (key: string) => keys.indexOf(key) >= 0} as unknown as VisibilityUser;
}

// --- unrestricted ------------------------------------------------------------

test('an article with no principals is visible to everyone', () => {
  assert.equal(isArticleVisibleToUser(article({}), alice, PROJECT), true);
});

test('empty principal sets do not restrict', () => {
  const a = article({permittedGroups: wfSet([]), permittedUsers: wfSet([])});
  assert.equal(isArticleVisibleToUser(a, alice, PROJECT), true);
});

// --- restricted to users -----------------------------------------------------

test('a listed user sees the article', () => {
  const a = article({permittedUsers: wfSet([{login: 'alice'}]), permittedGroups: wfSet([])});
  assert.equal(isArticleVisibleToUser(a, alice, PROJECT), true);
});

test('an unlisted user does not', () => {
  const a = article({permittedUsers: wfSet([{login: 'alice'}]), permittedGroups: wfSet([])});
  assert.equal(isArticleVisibleToUser(a, bob, PROJECT), false);
});

test('the author sees their own restricted article while they can create articles', () => {
  const a = article({author: {login: 'bob'}, permittedUsers: wfSet([{login: 'alice'}])});
  assert.equal(isArticleVisibleToUser(a, withPermissions('bob', 'READ_ARTICLE', 'CREATE_ARTICLE'), PROJECT), true);
});

test('an author who can no longer create articles is treated like anyone else', () => {
  const a = article({author: {login: 'bob'}, permittedUsers: wfSet([{login: 'alice'}])});
  assert.equal(isArticleVisibleToUser(a, withPermissions('bob', 'READ_ARTICLE'), PROJECT), false);
  // No hasPermission at all: fails closed.
  assert.equal(isArticleVisibleToUser(a, bob, PROJECT), false);
});

test('the create-article right counts only in the article\'s project', () => {
  const asked: unknown[] = [];
  // Can create articles somewhere else, not here.
  const author = {
    login: 'bob',
    hasPermission: (key: string, project?: unknown) => {
      asked.push([key, project]);
      return project !== PROJECT;
    }
  } as unknown as VisibilityUser;
  const a = article({author: {login: 'bob'}, permittedUsers: wfSet([{login: 'alice'}])});
  assert.equal(isArticleVisibleToUser(a, author, PROJECT), false);
  assert.deepEqual(asked, [['CREATE_ARTICLE', PROJECT]]);
});

// --- restricted to groups ----------------------------------------------------

test('membership is decided by the group member set, not by group name', () => {
  const a = article({permittedGroups: wfSet([group(alice)])});
  assert.equal(isArticleVisibleToUser(a, alice, PROJECT), true);
  assert.equal(isArticleVisibleToUser(a, bob, PROJECT), false);
});

test('any one of several permitted groups is enough', () => {
  const a = article({permittedGroups: wfSet([group(alice), group(bob)])});
  assert.equal(isArticleVisibleToUser(a, bob, PROJECT), true);
});

test('a group with no member set never grants access', () => {
  const a = article({permittedGroups: wfSet([{}])});
  assert.equal(isArticleVisibleToUser(a, alice, PROJECT), false);
});

// --- hostile inputs ----------------------------------------------------------

test('a group whose membership lookup throws is skipped, not fatal', () => {
  const denied = article({permittedGroups: wfSet([brokenGroup])});
  assert.equal(isArticleVisibleToUser(denied, alice, PROJECT), false);
  const granted = article({permittedGroups: wfSet([brokenGroup, group(alice)])});
  assert.equal(isArticleVisibleToUser(granted, alice, PROJECT), true);
});

test('a set whose isEmpty throws counts as empty', () => {
  const a = article({permittedGroups: brokenSet, permittedUsers: brokenSet});
  assert.equal(isArticleVisibleToUser(a, alice, PROJECT), true);
});

test('fields that are absent on this host degrade to unrestricted', () => {
  assert.equal(isArticleVisibleToUser(articleWithUnreadableFields(), alice, PROJECT), true);
});

test('a missing login never matches a missing login', () => {
  const anonymous: VisibilityUser = {};
  const a = article({author: {}, permittedUsers: wfSet([{}]), permittedGroups: wfSet([group(alice)])});
  assert.equal(isArticleVisibleToUser(a, anonymous, PROJECT), false);
});

// --- the read-hidden override ------------------------------------------------

test('the override follows hasPermission', () => {
  const asked: string[] = [];
  const admin = {
    login: 'admin',
    hasPermission: (key: string) => {
      asked.push(key);
      return true;
    }
  } as unknown as VisibilityUser;
  assert.equal(canReadHiddenContent(admin, {key: 'DEMO'}), true);
  // The scripting binding resolves the key via Permission.fromName(key.uppercase()).
  assert.deepEqual(asked, ['READ_HIDDEN_STUFF']);
});

test('the override is denied when hasPermission says no', () => {
  const user = {login: 'alice', hasPermission: () => false} as unknown as VisibilityUser;
  assert.equal(canReadHiddenContent(user, {}), false);
});

test('the override fails closed when hasPermission is absent or throws', () => {
  assert.equal(canReadHiddenContent(alice, {}), false);
  const broken = {
    login: 'alice',
    hasPermission: () => {
      throw new Error('unsupported');
    }
  } as unknown as VisibilityUser;
  assert.equal(canReadHiddenContent(broken, {}), false);
});

// --- the rating tab's article-read requirement --------------------------------

test('the article read is asked for this project first', () => {
  const asked: unknown[] = [];
  const user = {
    login: 'alice',
    hasPermission: (key: string, project?: unknown) => {
      asked.push([key, project]);
      return true;
    }
  } as unknown as VisibilityUser;
  assert.equal(canReadProjectArticles(user, {key: 'DEMO'}), true);
  // One call only: the global fallback is not reached once the project answers yes.
  assert.deepEqual(asked, [['READ_ARTICLE', {key: 'DEMO'}]]);
});

test('article read in another project does not open this one', () => {
  // hasPermission without a project answers "in any project"; that must never be asked.
  const user = {
    login: 'alice',
    hasPermission: (_key: string, project?: unknown) => project === undefined
  } as unknown as VisibilityUser;
  assert.equal(canReadProjectArticles(user, {key: 'DEMO'}), false);
  assert.equal(canReadProjectArticles(withPermissions('alice', 'READ_ARTICLE'), undefined), false);
});

test('no article read anywhere denies the ranking', () => {
  const user = {login: 'alice', hasPermission: () => false} as unknown as VisibilityUser;
  assert.equal(canReadProjectArticles(user, {key: 'DEMO'}), false);
});

test('the article read fails closed when hasPermission is absent or throws', () => {
  assert.equal(canReadProjectArticles(alice, {}), false);
  const broken = {
    login: 'alice',
    hasPermission: () => {
      throw new Error('unsupported');
    }
  } as unknown as VisibilityUser;
  assert.equal(canReadProjectArticles(broken, {}), false);
});

// --- Restrictions inherited from parent articles --------------------------------------------

function node(id: string, parent: WFArticle | null, restrictedTo?: VisibilityUser[]): WFArticle {
  return {
    id,
    parentArticle: parent,
    permittedUsers: wfSet(restrictedTo || []),
    permittedGroups: wfSet([])
  } as unknown as WFArticle;
}

test('an unrestricted article with no parent is readable', () => {
  assert.equal(isArticleReadableWithAncestors(node('A-1', null), bob, PROJECT), true);
});

test('a restricted parent hides an unrestricted child and grandchild', () => {
  const parent = node('A-1', null, [alice]);
  const child = node('A-2', parent);
  const grandchild = node('A-3', child);
  assert.equal(isArticleReadableWithAncestors(child, bob, PROJECT), false);
  assert.equal(isArticleReadableWithAncestors(grandchild, bob, PROJECT), false);
  assert.equal(isArticleReadableWithAncestors(grandchild, alice, PROJECT), true);
});

test('a restricted child under an open parent is still checked on its own', () => {
  const child = node('A-2', node('A-1', null), [alice]);
  assert.equal(isArticleReadableWithAncestors(child, bob, PROJECT), false);
  assert.equal(isArticleReadableWithAncestors(child, alice, PROJECT), true);
});

test('a parent chain that loops back ends the walk after checking every article once', () => {
  const a = node('A-1', null);
  const b = node('A-2', a);
  (a as {parentArticle: WFArticle}).parentArticle = b;
  assert.equal(isArticleReadableWithAncestors(b, bob, PROJECT), true);
  (a as {permittedUsers: unknown}).permittedUsers = wfSet([alice]);
  assert.equal(isArticleReadableWithAncestors(b, bob, PROJECT), false);
});

test('an unreadable parent or an endless chain hides the article', () => {
  const child = {id: 'A-2', permittedUsers: wfSet([]), permittedGroups: wfSet([])};
  Object.defineProperty(child, 'parentArticle', {
    get() {
      throw new Error('no access');
    }
  });
  assert.equal(isArticleReadableWithAncestors(child as WFArticle, alice, PROJECT), false);

  // No ids, so the loop guard cannot fire; the depth cap must.
  const endless = {permittedUsers: wfSet([]), permittedGroups: wfSet([])} as unknown as WFArticle;
  (endless as {parentArticle: WFArticle}).parentArticle = endless;
  assert.equal(isArticleReadableWithAncestors(endless, alice, PROJECT), false);
});

run('article visibility');
