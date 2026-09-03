// Run with: npm test
// The Workflow API objects are faked structurally — the point of these tests is that the filter
// keeps its guarantees against sets that are empty, absent, hostile or missing entirely.

import assert from 'node:assert/strict';

import {run, test} from '../tests/harness';
import {canReadHiddenContent, canReadProjectArticles, isArticleVisibleToUser} from './visibility';
import type {VisibilityUser, WFSecurable} from './visibility';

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

// --- unrestricted ------------------------------------------------------------

test('an article with no principals is visible to everyone', () => {
  assert.equal(isArticleVisibleToUser(article({}), alice), true);
});

test('empty principal sets do not restrict', () => {
  const a = article({permittedGroups: wfSet([]), permittedUsers: wfSet([])});
  assert.equal(isArticleVisibleToUser(a, alice), true);
});

// --- restricted to users -----------------------------------------------------

test('a listed user sees the article', () => {
  const a = article({permittedUsers: wfSet([{login: 'alice'}]), permittedGroups: wfSet([])});
  assert.equal(isArticleVisibleToUser(a, alice), true);
});

test('an unlisted user does not', () => {
  const a = article({permittedUsers: wfSet([{login: 'alice'}]), permittedGroups: wfSet([])});
  assert.equal(isArticleVisibleToUser(a, bob), false);
});

test('the author sees their own restricted article', () => {
  const a = article({author: {login: 'bob'}, permittedUsers: wfSet([{login: 'alice'}])});
  assert.equal(isArticleVisibleToUser(a, bob), true);
});

// --- restricted to groups ----------------------------------------------------

test('membership is decided by the group member set, not by group name', () => {
  const a = article({permittedGroups: wfSet([group(alice)])});
  assert.equal(isArticleVisibleToUser(a, alice), true);
  assert.equal(isArticleVisibleToUser(a, bob), false);
});

test('any one of several permitted groups is enough', () => {
  const a = article({permittedGroups: wfSet([group(alice), group(bob)])});
  assert.equal(isArticleVisibleToUser(a, bob), true);
});

test('a group with no member set never grants access', () => {
  const a = article({permittedGroups: wfSet([{}])});
  assert.equal(isArticleVisibleToUser(a, alice), false);
});

// --- hostile inputs ----------------------------------------------------------

test('a group whose membership lookup throws is skipped, not fatal', () => {
  const denied = article({permittedGroups: wfSet([brokenGroup])});
  assert.equal(isArticleVisibleToUser(denied, alice), false);
  const granted = article({permittedGroups: wfSet([brokenGroup, group(alice)])});
  assert.equal(isArticleVisibleToUser(granted, alice), true);
});

test('a set whose isEmpty throws counts as empty', () => {
  const a = article({permittedGroups: brokenSet, permittedUsers: brokenSet});
  assert.equal(isArticleVisibleToUser(a, alice), true);
});

test('fields that are absent on this host degrade to unrestricted', () => {
  assert.equal(isArticleVisibleToUser(articleWithUnreadableFields(), alice), true);
});

test('a missing login never matches a missing login', () => {
  const anonymous: VisibilityUser = {};
  const a = article({author: {}, permittedUsers: wfSet([{}]), permittedGroups: wfSet([group(alice)])});
  assert.equal(isArticleVisibleToUser(a, anonymous), false);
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

test('a global role counts even when the project assignment does not', () => {
  const user = {
    login: 'alice',
    hasPermission: (_key: string, project?: unknown) => project === undefined
  } as unknown as VisibilityUser;
  assert.equal(canReadProjectArticles(user, {key: 'DEMO'}), true);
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

run('article visibility');
