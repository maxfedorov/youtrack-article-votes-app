// Vote arithmetic and storage, deliberately free of any YouTrack API import so `npm test` can
// exercise it under plain node. The handlers only glue this to `ctx`.
//
// The model is a map keyed by the voter: casting is an assignment, switching is an overwrite,
// withdrawing is a delete. A double vote is not representable, so no guard has to enforce it.

/** The two directions a vote can take. */
export type VoteValue = 1 | -1;

/** `0` is not a stored value — it is the request to withdraw, and the absence of a vote. */
export type VoteInput = VoteValue | 0;

/** Voter ring ID → direction. Never serialized to a client. */
export type VoteMap = Record<string, VoteValue>;

export type VoteTally = {up: number; down: number};

/** What both endpoints return. Counts, never identities. */
export type VoteState = {
  up: number;
  down: number;
  /** `up - down`, precomputed so the client never has to agree with us on the formula. */
  score: number;
  /** The caller's own vote, `0` when they have not voted. */
  myVote: VoteInput;
  /** `false` for the guest account, which cannot be told apart from the next guest. */
  canVote: boolean;
};

/** The four extension properties this app declares on `Article`, as written. */
export type VotesStore = {
  votes?: string;
  voteUp?: number;
  voteDown?: number;
  hasVotes?: string;
};

/**
 * The same properties as read back. An entity that has not been narrowed to this app's schema
 * hands them over as loosely typed values, which is exactly why every reader below is defensive.
 */
export type VotesStoreRead = {
  votes?: unknown;
  voteUp?: unknown;
  voteDown?: unknown;
};

/** The marker value `hasVotes` carries while an article has at least one vote. */
export const HAS_VOTES = 'true';

export function isVoteInput(value: unknown): value is VoteInput {
  return value === 1 || value === -1 || value === 0;
}

/**
 * Reads the stored map, tolerating everything: absent, empty, not JSON, JSON that is not an
 * object, and entries whose direction is not ±1. Corrupted storage degrades to "nobody voted"
 * rather than to a 500 on every article view.
 */
export function parseVotes(raw: unknown): VoteMap {
  if (typeof raw !== 'string' || raw.length === 0) {
    return {};
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof decoded !== 'object' || decoded === null || Array.isArray(decoded)) {
    return {};
  }
  const map: VoteMap = {};
  Object.keys(decoded as Record<string, unknown>).forEach(ringId => {
    const value = (decoded as Record<string, unknown>)[ringId];
    if (ringId.length > 0 && (value === 1 || value === -1)) {
      map[ringId] = value;
    }
  });
  return map;
}

export function tally(map: VoteMap): VoteTally {
  let up = 0;
  let down = 0;
  Object.keys(map).forEach(ringId => {
    if (map[ringId] === 1) {
      up++;
    } else {
      down++;
    }
  });
  return {up, down};
}

/**
 * Returns a new map with the voter's vote set, switched or removed. Pure — the input is not
 * touched, which is what makes a failed write leave the client showing the server's state.
 */
export function applyVote(map: VoteMap, ringId: string, vote: VoteInput): VoteMap {
  const next: VoteMap = {};
  Object.keys(map).forEach(key => {
    next[key] = map[key];
  });
  if (vote === 0) {
    delete next[ringId];
  } else {
    next[ringId] = vote;
  }
  return next;
}

/**
 * Coerces a stored aggregate to a count. Extension properties declared `integer` are expected to
 * come back as numbers, but a string survives this too, so the app does not depend on which.
 */
function toCount(value: unknown): number {
  const parsed = typeof value === 'number' ? value : parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

/**
 * The counts for an article. Uses the aggregates, which is the whole reason they exist — the
 * rating tab reads two numbers per article instead of parsing a map per article. Falls back to
 * the map when both are zero, so an article whose aggregates were never written still reports
 * correctly. Callers that already hold the parsed map pass it in to save a second parse.
 */
export function readTally(store: VotesStoreRead, map?: VoteMap): VoteTally {
  const up = toCount(store.voteUp);
  const down = toCount(store.voteDown);
  if (up === 0 && down === 0) {
    return tally(map ?? parseVotes(store.votes));
  }
  return {up, down};
}

export function readVotes(store: VotesStoreRead): VoteMap {
  return parseVotes(store.votes);
}

/**
 * Persists a map and the aggregates derived from it in one place, so the two can never drift.
 * `hasVotes` is the marker `Article.findByExtensionProperties` matches on; it is cleared when the
 * last vote goes, which keeps the rating tab's candidate set to genuinely voted articles.
 */
export function writeVotes(store: VotesStore, map: VoteMap): VoteTally {
  const counts = tally(map);
  store.votes = JSON.stringify(map);
  store.voteUp = counts.up;
  store.voteDown = counts.down;
  store.hasVotes = counts.up + counts.down > 0 ? HAS_VOTES : '';
  return counts;
}

export function stateOf(counts: VoteTally, myVote: VoteInput, canVote: boolean): VoteState {
  return {
    up: counts.up,
    down: counts.down,
    score: counts.up - counts.down,
    myVote,
    canVote
  };
}

/**
 * The vote the caller currently holds. An anonymous caller has no stable identity, so they hold
 * none by definition.
 */
export function myVoteOf(map: VoteMap, ringId: string | undefined): VoteInput {
  if (!ringId) {
    return 0;
  }
  return map[ringId] ?? 0;
}

/**
 * The stable identity a vote is recorded under, or `undefined` when the caller has none. Everyone
 * reading anonymously arrives as the one shared guest account, so a guest vote would be a vote
 * cast by "anonymous" collectively and would be unwithdrawable by whoever cast it. Refused
 * instead — the widget still renders, with its arrows disabled.
 */
export function voterId(user: {login?: string; ringId?: string} | undefined): string | undefined {
  const guestLogin = 'guest';
  if (!user || !user.ringId || user.login === guestLogin) {
    return undefined;
  }
  return user.ringId;
}

/** The three ways the rating tab can rank a project's articles. */
export type RankOrder = 'desc' | 'asc' | 'votes';

/** Reads the `order` query parameter. Anything unrecognised ranks best-first. */
export function rankOrderOf(raw: string | undefined): RankOrder {
  return raw === 'asc' || raw === 'votes' ? raw : 'desc';
}

/** What ranking needs to know about an article. */
export type RankedRow = VoteTally & {score: number; updated: number};

/**
 * Sorts in place. Rating first. Equal ratings go to the clearer verdict — the one with fewer votes
 * against the side being ranked — so best-first puts a 10/0 article above a 20/10 one, and
 * worst-first puts 0/10 above 10/20. By votes the total decides and the rating only breaks ties, so
 * a 30/30 article sits above a 20/0 one: that list is "what people read", not "what people liked".
 * Whatever the order, a stale tie never outranks a fresh one.
 */
export function rankRows<T extends RankedRow>(rows: T[], order: RankOrder): T[] {
  const byRecency = (a: T, b: T) => b.updated - a.updated;
  const total = (row: T) => row.up + row.down;
  if (order === 'asc') {
    return rows.sort((a, b) => (a.score - b.score) || (a.up - b.up) || byRecency(a, b));
  }
  if (order === 'votes') {
    return rows.sort((a, b) => (total(b) - total(a)) || (b.score - a.score) || byRecency(a, b));
  }
  return rows.sort((a, b) => (b.score - a.score) || (a.down - b.down) || byRecency(a, b));
}
