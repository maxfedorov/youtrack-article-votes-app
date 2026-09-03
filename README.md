# Article Votes

Upvote and downvote knowledge base articles, and see the highest rated ones per project.

Under an article's title the app adds a single row: an up arrow, the article's rating, a down arrow.
Readers who found the article useful click up, readers who did not click down, and the number in the
middle is the difference between the two. A project tab then ranks the project's articles by that
number, so the knowledge base has a "what actually helped people" list that nobody has to curate.

```
  ˄ 12 ˅        ← under the article title
```

## Who can vote

Anyone who can read the article. Voting asks for `READ_ARTICLE` and nothing else — there is no
separate "may vote" right to grant and no project setting to switch on beyond attaching the app.
Reading the project's ranking additionally requires `READ_PROJECT`: the Top Articles tab is
aggregated project insight, so it is shown and served only to members of the project.

Signed-in readers only. Everyone browsing anonymously arrives as the same shared guest account, so a
guest vote would be a vote cast by "anonymous" collectively, and whoever cast it could never take it
back. The widget still renders for guests, with its arrows disabled.

## What a vote does

A vote is a single value per person per article, so the three things a reader can do are the three
things the app can store:

| The reader | The app |
| --- | --- |
| clicks an arrow | records that vote |
| clicks the other arrow | replaces the vote — the old one is gone, not kept |
| clicks the arrow they already hold | removes the vote |

There is no way to stack two votes in the same direction: a second upvote from the same person
overwrites the first rather than adding to it. Change your mind as often as you like; the article
counts you once.

An article nobody has voted on reads **No votes** between its arrows, rather than announcing a zero it
has not earned — "nobody voted" and "the votes cancelled out" are different things and should not look
alike. Once there is a rating, hovering it shows the breakdown behind it: how many upvotes, how many
downvotes.

## Nobody sees who voted

Voter identities never leave the backend. The endpoints answer with counts and with your own current
vote; there is no endpoint, widget, tooltip or export that names a voter, and no "voted by" list to
open. Trust in an article comes from its rating, not from recognising the names behind it.

Mechanically, each article stores a map of voter → direction in the app's own storage, and the app's
endpoints are the only readers of it. What they return is `{up, down, score, myVote}` — `myVote`
being yours, computed from the map for you alone.

Two things worth knowing:

- **The app log records vote activity.** Each vote logs the article and its new totals; YouTrack
  stamps every app log line with the caller. A system administrator reading the app's log can
  therefore work out that a particular person voted and which way. Nothing outside that log exposes
  it.
- **Withdrawn votes leave no trace.** Removing a vote deletes the entry rather than marking it, so
  the storage cannot be mined for votes people took back.

## The project tab

**Top Articles** in a project's sidebar lists that project's articles by rating. Twenty rows: the
article ID, the title, the rating, and the up/down split behind it. Both the ID and the title link to
the article — the ID is what you quote in a conversation, the title is what you scan for.

Two orderings, switched with one toggle:

- **Highest rated** — what to point a reader at.
- **Lowest rated** — what to go and rewrite. The articles readers disagreed with are the ones worth
  the editing time, and they are invisible in a list that only shows the top.

Ties are broken by the number of votes on the side being ranked, then by recency: descending, a 10/0
article outranks a 20/10 one; ascending, 0/10 comes before 10/20. That is not the same list reversed —
the most contested article at each end sorts first, because a 0/10 is a clearer verdict than a 10/20.

The list is filtered on the backend against each article's own visibility, so an article restricted
to a group you are not in never reaches your browser — not even its title. Titles are then fetched
with your own credentials, which is a second, independent check: an article that stopped being
readable between the ranking and the fetch drops out of the list rather than appearing without a
name.

Only articles with at least one vote are considered, so the tab reflects what readers have judged
rather than everything the project has ever published.

## Storage, and what happens if the app is removed

Votes live in the app's extension properties on each article: the voter map, the two counts derived
from it, and a marker that makes voted articles indexable. Uninstalling the app discards them, the
way it discards any app's data. Reinstalling starts from zero — there is no export, and votes are
deliberately not YouTrack custom fields, so they are also not searchable or sortable through
YouTrack's own query language.

Each voter adds roughly thirty bytes to the article they voted on.

## Requirements

- YouTrack 2026.2 or later, which the manifest enforces. The per-article visibility fields the tab's
  backend filter reads arrived in 2026.1, and the app's toolchain targets 2026.2, so that is the
  floor. It has been run on 2026.3.
- No app settings to configure, and no custom fields added to any project.

## Development

```bash
npm install
npm run build          # backend → lint → frontend → validate, in that order
npm run watch          # rebuild and upload on every change
npm test               # the vote and visibility unit tests
```

The backend must build before the frontend: it generates the typed API client the widgets import.

```
src/backend/votes/votes.ts        vote arithmetic and storage, no YouTrack imports, unit-tested
src/backend/utils/visibility.ts   per-user article visibility for the project tab
src/backend/router/article/       votes/GET.ts — read state; vote/POST.ts — cast, switch, withdraw
src/backend/router/project/       top/GET.ts — the ranking, filtered and sorted on the backend
src/widgets/article-votes/        the row under the article title
src/widgets/top-articles/         the project tab
```

## Installation

### Manually

1. `npm install`
2. `npm run build`
3. Archive "dist" folder into a single ZIP file
4. Go to `/admin/apps` and import app from ZIP archive
5. Select desired projects on projects tab in the app sidebar

### With CLI

1. `npm install`
2. `npm run build && npm run upload -- --host %YOUTRACK_URL% --token %PERMANENT_USER_TOKEN%`
3. Select desired projects on the apps page
