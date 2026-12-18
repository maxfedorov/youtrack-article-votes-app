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

/**
 * Voter ring ID → the day their current vote was cast, in whole days since 1970. Kept beside the
 * vote map rather than inside it, so a version that predates it still reads every vote. A day is
 * all Trending needs, and it says less about the voter than a timestamp would. Never serialized to
 * a client.
 */
export type VoteTimes = Record<string, number>;

/** The extension properties this app declares on `Article`, as written. */
export type VotesStore = {
  votes?: string;
  voteUp?: number;
  voteDown?: number;
  hasVotes?: string;
  voteTimes?: string;
  /** A Project entity reference; typed loosely so the pure helpers stay testable without one. */
  votedIn?: unknown;
};

/**
 * The same properties as read back. An entity that has not been narrowed to this app's schema
 * hands them over as loosely typed values, which is exactly why every reader below is defensive.
 */
export type VotesStoreRead = {
  votes?: unknown;
  voteUp?: unknown;
  voteDown?: unknown;
  voteTimes?: unknown;
};

/** The marker value `hasVotes` carries while an article has at least one vote. */
export const HAS_VOTES = 'true';

export function isVoteInput(value: unknown): value is VoteInput {
  return value === 1 || value === -1 || value === 0;
}

/** Parses a stored JSON object, or `null` for anything that is not one. */
function parseObject(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || raw.length === 0) {
    return null;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof decoded !== 'object' || decoded === null || Array.isArray(decoded)) {
    return null;
  }
  return decoded as Record<string, unknown>;
}

/**
 * Reads the stored map, tolerating everything: absent, empty, not JSON, JSON that is not an
 * object, and entries whose direction is not ±1. Corrupted storage degrades to "nobody voted"
 * rather than to a 500 on every article view.
 */
export function parseVotes(raw: unknown): VoteMap {
  const decoded = parseObject(raw);
  const map: VoteMap = {};
  if (decoded) {
    Object.keys(decoded).forEach(ringId => {
      const value = decoded[ringId];
      if (ringId.length > 0 && (value === 1 || value === -1)) {
        map[ringId] = value;
      }
    });
  }
  return map;
}

/** Reads the stored vote days with the same tolerance: anything that is not a whole day is dropped. */
export function parseVoteTimes(raw: unknown): VoteTimes {
  const decoded = parseObject(raw);
  const times: VoteTimes = {};
  if (decoded) {
    Object.keys(decoded).forEach(ringId => {
      const value = decoded[ringId];
      if (ringId.length > 0 && typeof value === 'number' && Number.isInteger(value) && value >= 0) {
        times[ringId] = value;
      }
    });
  }
  return times;
}

/** Whole days since 1970, the unit vote times are kept in. */
export function dayOf(epochMillis: number): number {
  const msPerDay = 86400000;
  return Math.floor(epochMillis / msPerDay);
}

/**
 * Returns the vote days after a vote, given the map as it was *before* the vote. A new or switched
 * vote is dated today; a withdrawn one loses its date. Repeating the vote already held keeps the
 * original date, so re-sending a vote cannot refresh its weight in Trending. Dates of voters no
 * longer in the map are dropped, so the two maps cannot drift apart.
 */
export function applyVoteTime(times: VoteTimes, before: VoteMap, ringId: string, vote: VoteInput, today: number): VoteTimes {
  const next: VoteTimes = {};
  Object.keys(times).forEach(key => {
    if (key !== ringId && before[key] !== undefined) {
      next[key] = times[key];
    }
  });
  if (vote !== 0) {
    next[ringId] = before[ringId] === vote && times[ringId] !== undefined ? times[ringId] : today;
  }
  return next;
}

/**
 * How many days it takes a vote to lose half its weight in Trending. A month suits a knowledge base:
 * an article praised last week is still clearly trending, one praised half a year ago barely is.
 */
export const TRENDING_HALF_LIFE_DAYS = 30;

/**
 * The Trending score: every vote counts +1 or −1 as in the rating, multiplied by
 * 0.5^(age in days / half-life). Recent downvotes therefore pull an article *down*, the same as in
 * the rating — Trending is "what readers like now", not "what is being voted on". A vote with no
 * date was cast before dates were kept, and counts as too old to matter.
 */
export function trendOf(map: VoteMap, times: VoteTimes, today: number): number {
  const half = 0.5;
  let trend = 0;
  Object.keys(map).forEach(ringId => {
    const day = times[ringId];
    if (day !== undefined) {
      const age = Math.max(0, today - day);
      trend += map[ringId] * Math.pow(half, age / TRENDING_HALF_LIFE_DAYS);
    }
  });
  return trend;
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

export function readVoteTimes(store: VotesStoreRead): VoteTimes {
  return parseVoteTimes(store.voteTimes);
}

/**
 * Persists a map and the aggregates derived from it in one place, so the two can never drift.
 *
 * `votedIn` is what the rating tab looks voted articles up by: the article's project while it has
 * votes, nothing once the last vote goes, so a project's lookup returns only its own voted articles.
 * `hasVotes` is the instance-wide marker earlier versions looked up by. It is still written, so a
 * downgrade keeps listing every voted article.
 */
export function writeVotes(store: VotesStore, map: VoteMap, times: VoteTimes, project: unknown): VoteTally {
  const counts = tally(map);
  const voted = counts.up + counts.down > 0;
  store.votes = JSON.stringify(map);
  store.voteTimes = JSON.stringify(times);
  store.voteUp = counts.up;
  store.voteDown = counts.down;
  store.hasVotes = voted ? HAS_VOTES : '';
  store.votedIn = voted ? project : null;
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

/** The four ways the rating tab can rank a project's articles. */
export type RankOrder = 'desc' | 'asc' | 'votes' | 'trending';

/** Reads the `order` query parameter. Anything unrecognised ranks best-first. */
export function rankOrderOf(raw: string | undefined): RankOrder {
  return raw === 'asc' || raw === 'votes' || raw === 'trending' ? raw : 'desc';
}

/** What ranking needs to know about an article. `trend` is only read by the Trending order. */
export type RankedRow = VoteTally & {score: number; updated: number; trend?: number};

/**
 * Sorts in place. Rating first. Equal ratings go to the clearer verdict — the one with fewer votes
 * against the side being ranked — so best-first puts a 10/0 article above a 20/10 one, and
 * worst-first puts 0/10 above 10/20. By votes the total decides and the rating only breaks ties, so
 * a 30/30 article sits above a 20/0 one: that list is "what people read", not "what people liked".
 * Trending ranks by `trendOf` and lets the plain rating break ties.
 * Whatever the order, a stale tie never outranks a fresh one.
 */
export function rankRows<T extends RankedRow>(rows: T[], order: RankOrder): T[] {
  const byRecency = (a: T, b: T) => b.updated - a.updated;
  const total = (row: T) => row.up + row.down;
  if (order === 'asc') {
    return rows.sort((a, b) => (a.score - b.score) || (a.up - b.up) || byRecency(a, b));
  }
  if (order === 'trending') {
    return rows.sort((a, b) => ((b.trend ?? 0) - (a.trend ?? 0)) || (b.score - a.score) || byRecency(a, b));
  }
  if (order === 'votes') {
    return rows.sort((a, b) => (total(b) - total(a)) || (b.score - a.score) || byRecency(a, b));
  }
  return rows.sort((a, b) => (b.score - a.score) || (a.down - b.down) || byRecency(a, b));
}
