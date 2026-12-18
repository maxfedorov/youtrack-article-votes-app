// Run with: npm test
// Bundled by esbuild and executed by plain node — nothing here may touch the YouTrack runtime.

import assert from 'node:assert/strict';

import {run, test} from '../tests/harness';
import {
  applyVote,
  applyVoteTime,
  dayOf,
  myVoteOf,
  rankOrderOf,
  rankRows,
  parseVotes,
  parseVoteTimes,
  readTally,
  stateOf,
  tally,
  trendOf,
  voterId,
  writeVotes,
  HAS_VOTES,
  TRENDING_HALF_LIFE_DAYS
} from './votes';
import type {VoteMap, VotesStore} from './votes';

// --- applyVote: the whole correctness argument for the vote model -------------

test('first vote is recorded', () => {
  const next = applyVote({}, 'u1', 1);
  assert.deepEqual(next, {u1: 1});
  assert.deepEqual(tally(next), {up: 1, down: 0});
});

test('repeating the same direction is a no-op, never a second vote', () => {
  const first = applyVote({}, 'u1', 1);
  const second = applyVote(first, 'u1', 1);
  assert.deepEqual(second, {u1: 1});
  assert.deepEqual(tally(second), {up: 1, down: 0});
});

test('switching direction replaces the vote instead of adding one', () => {
  const up = applyVote({}, 'u1', 1);
  const down = applyVote(up, 'u1', -1);
  assert.deepEqual(down, {u1: -1});
  assert.deepEqual(tally(down), {up: 0, down: 1});
});

test('withdrawing removes the vote', () => {
  const up = applyVote({}, 'u1', 1);
  const none = applyVote(up, 'u1', 0);
  assert.deepEqual(none, {});
  assert.deepEqual(tally(none), {up: 0, down: 0});
});

test('withdrawing a vote that was never cast changes nothing', () => {
  const map: VoteMap = {u2: -1};
  const next = applyVote(map, 'u1', 0);
  assert.deepEqual(next, {u2: -1});
});

test('applyVote does not mutate its input', () => {
  const map: VoteMap = {u1: 1};
  applyVote(map, 'u1', -1);
  applyVote(map, 'u2', 1);
  assert.deepEqual(map, {u1: 1});
});

test('one voter cannot affect another voter', () => {
  let map: VoteMap = {};
  map = applyVote(map, 'u1', 1);
  map = applyVote(map, 'u2', 1);
  map = applyVote(map, 'u3', -1);
  map = applyVote(map, 'u1', 0);
  assert.deepEqual(map, {u2: 1, u3: -1});
  assert.deepEqual(tally(map), {up: 1, down: 1});
});

// --- parseVotes: corrupted storage must degrade, not throw --------------------

test('parseVotes tolerates absent and empty storage', () => {
  const notAString = 42;
  assert.deepEqual(parseVotes(undefined), {});
  assert.deepEqual(parseVotes(null), {});
  assert.deepEqual(parseVotes(''), {});
  assert.deepEqual(parseVotes(notAString), {});
});

test('parseVotes tolerates malformed JSON and wrong shapes', () => {
  assert.deepEqual(parseVotes('{not json'), {});
  assert.deepEqual(parseVotes('[1,2,3]'), {});
  assert.deepEqual(parseVotes('null'), {});
  assert.deepEqual(parseVotes('"a string"'), {});
});

test('parseVotes drops entries that are not a direction', () => {
  const map = parseVotes('{"u1":1,"u2":-1,"u3":0,"u4":"1","u5":2,"u6":null,"":1}');
  assert.deepEqual(map, {u1: 1, u2: -1});
  assert.deepEqual(tally(map), {up: 1, down: 1});
});

test('a vote on top of a corrupted map still works', () => {
  const next = applyVote(parseVotes('garbage'), 'u1', -1);
  assert.deepEqual(next, {u1: -1});
});

// --- storage round-trip ------------------------------------------------------

const PROJECT = {key: 'DEMO'};

test('writeVotes stores the map, both aggregates, the marker and the project', () => {
  const store: VotesStore = {};
  const counts = writeVotes(store, {u1: 1, u2: 1, u3: -1}, {u1: 100}, PROJECT);
  assert.deepEqual(counts, {up: 2, down: 1});
  assert.equal(store.voteUp, 2);
  assert.equal(store.voteDown, 1);
  assert.equal(store.hasVotes, HAS_VOTES);
  assert.equal(store.votedIn, PROJECT);
  assert.deepEqual(parseVotes(store.votes), {u1: 1, u2: 1, u3: -1});
  assert.deepEqual(parseVoteTimes(store.voteTimes), {u1: 100});
});

test('writeVotes clears the marker and the project when the last vote is withdrawn', () => {
  const store: VotesStore = {};
  writeVotes(store, {u1: 1}, {u1: 100}, PROJECT);
  writeVotes(store, applyVote(parseVotes(store.votes), 'u1', 0), {}, PROJECT);
  assert.equal(store.hasVotes, '');
  assert.equal(store.votedIn, null);
  assert.equal(store.voteUp, 0);
  assert.equal(store.voteDown, 0);
  assert.deepEqual(readTally(store), {up: 0, down: 0});
});

test('readTally uses the aggregates when they are present', () => {
  // The map is deliberately absent: the rating tab must not need it.
  assert.deepEqual(readTally({voteUp: 12, voteDown: 3}), {up: 12, down: 3});
});

test('readTally accepts aggregates that came back as strings', () => {
  const store = {voteUp: '12', voteDown: '3'} as unknown as VotesStore;
  assert.deepEqual(readTally(store), {up: 12, down: 3});
});

test('readTally ignores nonsense aggregates', () => {
  const store = {voteUp: 'x', voteDown: -5} as unknown as VotesStore;
  assert.deepEqual(readTally(store), {up: 0, down: 0});
});

test('readTally falls back to the map when no aggregate was ever written', () => {
  assert.deepEqual(readTally({votes: '{"u1":1,"u2":-1,"u3":1}'}), {up: 2, down: 1});
});

test('readTally reports nothing for an article nobody voted on', () => {
  assert.deepEqual(readTally({}), {up: 0, down: 0});
});

// --- the response shape ------------------------------------------------------

test('score is up minus down and can go negative', () => {
  const twoUpFiveDown = -3;
  assert.equal(stateOf({up: 2, down: 5}, 0, true).score, twoUpFiveDown);
  assert.equal(stateOf({up: 5, down: 5}, 1, true).score, 0);
});

test('a response never carries voter identities', () => {
  const state = stateOf(tally({u1: 1, u2: -1}), 1, true);
  assert.deepEqual(Object.keys(state).sort(), ['canVote', 'down', 'myVote', 'score', 'up']);
  assert.ok(!JSON.stringify(state).includes('u1'));
});

test('myVoteOf reports the caller own vote only', () => {
  const map: VoteMap = {u1: 1, u2: -1};
  assert.equal(myVoteOf(map, 'u1'), 1);
  assert.equal(myVoteOf(map, 'u2'), -1);
  assert.equal(myVoteOf(map, 'u3'), 0);
});

test('an anonymous caller holds no vote', () => {
  assert.equal(myVoteOf({u1: 1}, undefined), 0);
  assert.equal(myVoteOf({u1: 1}, ''), 0);
});

// --- who is allowed to vote --------------------------------------------------

test('a signed-in user votes under their ring ID', () => {
  assert.equal(voterId({login: 'alice', ringId: 'ring-1'}), 'ring-1');
});

test('the shared guest account cannot own a vote', () => {
  assert.equal(voterId({login: 'guest', ringId: 'ring-guest'}), undefined);
});

test('a user without a ring ID cannot own a vote', () => {
  assert.equal(voterId({login: 'alice'}), undefined);
  assert.equal(voterId({login: 'alice', ringId: ''}), undefined);
  assert.equal(voterId(undefined), undefined);
});

test('readTally can reuse a map the caller already parsed', () => {
  assert.deepEqual(readTally({}, {u1: 1, u2: 1}), {up: 2, down: 0});
  // Aggregates still win when they were written.
  assert.deepEqual(readTally({voteUp: 5, voteDown: 1}, {u1: 1}), {up: 5, down: 1});
});

// --- ranking -----------------------------------------------------------------

type Ranked = {id: string; up: number; down: number; score: number; updated: number};

function row(id: string, up: number, down: number, updated = 0): Ranked {
  return {id, up, down, score: up - down, updated};
}

function ids(rows: Ranked[]): string[] {
  return rows.map(r => r.id);
}

test('an unknown order ranks best-first', () => {
  assert.equal(rankOrderOf(undefined), 'desc');
  assert.equal(rankOrderOf('ASC'), 'desc');
  assert.equal(rankOrderOf('asc '), 'desc');
  assert.equal(rankOrderOf('asc'), 'asc');
  assert.equal(rankOrderOf('votes'), 'votes');
});

test('best-first breaks a tie by the clearer verdict, then by recency', () => {
  const rows = [row('contested', 20, 10), row('stale', 10, 0, 1), row('fresh', 10, 0, 2), row('low', 1, 0)];
  assert.deepEqual(ids(rankRows(rows, 'desc')), ['fresh', 'stale', 'contested', 'low']);
});

test('worst-first breaks a tie by the clearer verdict', () => {
  const rows = [row('contested', 10, 20), row('clear', 0, 10), row('top', 5, 0)];
  assert.deepEqual(ids(rankRows(rows, 'asc')), ['clear', 'contested', 'top']);
});

test('most-voted ranks by total, then by rating', () => {
  const rows = [row('loved', 20, 0), row('split', 30, 30), row('quiet', 1, 0), row('liked', 15, 5)];
  assert.deepEqual(ids(rankRows(rows, 'votes')), ['split', 'loved', 'liked', 'quiet']);
});

// --- vote dates and Trending ------------------------------------------------------

const TODAY = 20000;

test('dayOf counts whole days since 1970', () => {
  assert.equal(dayOf(0), 0);
  assert.equal(dayOf(86400000 - 1), 0);
  assert.equal(dayOf(86400000 * 3 + 5), 3);
});

test('parseVoteTimes drops anything that is not a whole day', () => {
  assert.deepEqual(parseVoteTimes(undefined), {});
  assert.deepEqual(parseVoteTimes('not json'), {});
  assert.deepEqual(parseVoteTimes('[1]'), {});
  assert.deepEqual(parseVoteTimes('{"a":5,"b":"5","c":1.5,"d":-1,"":3}'), {a: 5});
});

test('a new vote is dated today', () => {
  assert.deepEqual(applyVoteTime({}, {}, 'u1', 1, TODAY), {u1: TODAY});
});

test('repeating the vote already held keeps its date', () => {
  assert.deepEqual(applyVoteTime({u1: 10}, {u1: 1}, 'u1', 1, TODAY), {u1: 10});
});

test('switching a vote dates it today', () => {
  assert.deepEqual(applyVoteTime({u1: 10}, {u1: 1}, 'u1', -1, TODAY), {u1: TODAY});
});

test('a vote kept from before dates were stored is dated when it is next sent', () => {
  assert.deepEqual(applyVoteTime({}, {u1: 1}, 'u1', 1, TODAY), {u1: TODAY});
});

test('withdrawing removes the date, and dates of absent voters are dropped', () => {
  assert.deepEqual(applyVoteTime({u1: 10, u2: 11, gone: 3}, {u1: 1, u2: -1}, 'u1', 0, TODAY), {u2: 11});
});

test('a vote cast today counts in full, one a half-life old counts half', () => {
  assert.equal(trendOf({u1: 1}, {u1: TODAY}, TODAY), 1);
  assert.equal(trendOf({u1: 1}, {u1: TODAY - TRENDING_HALF_LIFE_DAYS}, TODAY), 0.5);
  assert.equal(trendOf({u1: -1}, {u1: TODAY - 2 * TRENDING_HALF_LIFE_DAYS}, TODAY), -0.25);
});

test('recent downvotes pull the trend down', () => {
  const map = {old1: 1, old2: 1, old3: 1, new1: -1, new2: -1} as VoteMap;
  const times = {old1: TODAY - 365, old2: TODAY - 365, old3: TODAY - 365, new1: TODAY, new2: TODAY};
  assert.ok(trendOf(map, times, TODAY) < 0);
});

test('undated votes do not count towards the trend', () => {
  assert.equal(trendOf({u1: 1, u2: 1}, {u2: TODAY}, TODAY), 1);
});

test('trending ranks by trend, then by rating', () => {
  const rows = [
    {...row('steady', 30, 0), trend: 0.4},
    {...row('rising', 5, 0), trend: 4.2},
    {...row('tied-better', 9, 0), trend: 1},
    {...row('tied', 3, 0), trend: 1}
  ];
  assert.deepEqual(ids(rankRows(rows, 'trending')), ['rising', 'tied-better', 'tied', 'steady']);
  assert.equal(rankOrderOf('trending'), 'trending');
});

run('vote arithmetic and storage');
