# Article Votes

Upvote and downvote knowledge base articles, and see the highest rated ones per project.

Under an article's title the app adds a single control: an up arrow, the article's rating and a down
arrow, together in one rounded button.
Readers who found the article useful click up, readers who did not click down, and the number in the
middle is the difference between the two. A project tab then ranks the project's articles by that
number, so the knowledge base has a "what actually helped people" list that nobody has to curate.

```
  ( ↑ 12 ↓ )        ← under the article title
```

## Who can vote

Anyone who can read the article. Voting asks for `READ_ARTICLE` and nothing else — there is no
separate "may vote" right to grant, no need for *Update Article*, and no project setting to switch on
beyond attaching the app. The Top Articles tab asks for the same `READ_ARTICLE` in its project:
whoever can read the knowledge base can see how it is rated, and someone who reads the project's
issues but not its articles does not get the tab at all.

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

The button takes the colour of your own vote — blue after an upvote, purple after a downvote, neutral
grey while you have not voted — so you can see at a glance where you stand. An article nobody has
voted on shows 0, and hovering it says that nobody has voted yet. Once there is a rating, hovering it
shows the breakdown behind it: how many upvotes, how many downvotes, and the share of readers who
found the article helpful. The rating keeps a fixed width, so the arrows stay put when the first vote
lands or the number changes.

## Nobody sees who voted

Voter identities never leave the backend. The endpoints answer with counts and with your own current
vote; there is no endpoint, widget, tooltip or export that names a voter, and no "voted by" list to
open. Trust in an article comes from its rating, not from recognising the names behind it.

Mechanically, each article stores a map of voter → direction, and a second map of voter → the day
the vote was cast, in the app's own storage. The app's endpoints are the only readers of both. What they return is `{up, down, score, myVote}` — `myVote`
being yours, computed from the map for you alone.

Two things worth knowing:

- **The app log records vote activity.** Each vote logs the article and its new totals; YouTrack
  stamps every app log line with the caller. A system administrator reading the app's log can
  therefore work out that a particular person voted and which way. Nothing outside that log exposes
  it.
- **Withdrawn votes leave no trace.** Removing a vote deletes the entry rather than marking it, so
  the storage cannot be mined for votes people took back.

## The project tab

**Top Articles** in a project's sidebar lists that project's articles by rating, twenty rows per
page, with Ring UI's pager under the table. Each row has the article ID, the title, the rating, the
share of votes that are upvotes (**Helpful**), and the up/down split behind it. Both
the ID and the title link to the article — the ID is what you quote in a conversation, the title is
what you scan for. Links open in the same tab, like any other link in YouTrack, and use the address
YouTrack gives the article.

Four rankings, switched with one toggle:

- **Highest rated** — what to point a reader at.
- **Lowest rated** — what to go and rewrite. The articles readers disagreed with are the ones worth
  the editing time, and they are invisible in a list that only shows the top.
- **Most voted** — what people actually read, whatever they thought of it. A 30/30 article sits
  above a 20/0 one here.
- **Trending** — what readers like now, rather than what they liked once. See below.

Equal ratings go to the clearer verdict, then to the more recently updated article: highest first, a
10/0 article outranks a 20/10 one; lowest first, 0/10 comes before 10/20.

### How Trending is calculated

Trending is the rating with time decay. Every vote counts +1 or −1, as in the rating, and loses half
its weight every 30 days:

```
trending = Σ direction × 0.5 ^ (age of the vote in days / 30)
```

A vote cast this week counts almost in full, one from a month ago counts half, and one from half a
year ago next to nothing. So an article that was praised two years ago and has not been touched
since slips out of Trending, while its place in Highest rated stays the same.

- **Recent downvotes pull an article down**, exactly as in the rating. Trending is "what readers like
  now", not "what is being voted on". Only articles whose decayed score is above zero are listed.
- **Switching a vote dates it again**; sending the vote you already hold again does not, so
  re-clicking cannot keep an article trending.
- **Votes cast before 1.2.0 have no date** and do not count towards Trending. They still count in
  every other ranking. Trending fills up as people vote.

The list is filtered on the backend the way YouTrack decides who can open an article: by the
article's own visibility and by that of every article above it, since a restricted parent hides its
whole subtree. The author of a restricted article sees it only while they can still create articles
in the project, as in YouTrack. An article you cannot open never reaches your browser — not even its
ID. Each page of the table, titles included, is one request.

Only articles with at least one vote are considered, so the tab reflects what readers have judged
rather than everything the project has ever published. They are looked up by project, so the tab's
cost follows the size of the project's ranking, not the number of voted articles on the instance.
An article moved to another project takes its rating with it, provided the app is attached to
the project it moves to. If it is attached only later, the article appears in that project's tab
with its next vote.

## Storage, and what happens if the app is removed

Votes live in the app's extension properties on each article: the voter map, the day each vote was
cast, the two counts derived from the map, a marker that makes voted articles indexable, and the
article's project, which the tab looks voted articles up by. Uninstalling the app discards them, the
way it discards any app's data. Reinstalling starts from zero — there is no export, and votes are
deliberately not YouTrack custom fields, so they are also not searchable or sortable through
YouTrack's own query language.

Each voter adds a little under a hundred bytes to the article they voted on: their ID and vote, and
their ID and the day of the vote.

## Requirements

- YouTrack 2026.2 or later, which the manifest enforces. The per-article visibility fields the tab's
  backend filter reads arrived in 2026.1, and the app's toolchain targets 2026.2, so that is the
  floor. It has been run on 2026.3 and 2026.4.
- No app settings to configure, and no custom fields added to any project.

## Development

```bash
npm install
npm run build          # backend → lint → typecheck → tests → frontend → validate, in that order
npm run dev            # rebuild and upload on every change, widgets served with hot reload
npm run watch          # rebuild and upload on every change
npm test               # the vote, ranking and visibility unit tests
npm run typecheck      # type-check the widgets — Vite strips types without checking them
```

The backend must build before the frontend: it generates the typed API client the widgets import.

```
src/backend/votes/votes.ts        vote arithmetic, storage and ranking, no YouTrack imports, unit-tested
src/backend/utils/visibility.ts   per-user article visibility for the project tab, parents included
src/backend/ranking/candidates.ts the project's voted articles, looked up by project
src/backend/router/article/       votes/GET.ts — read state; vote/POST.ts — cast, switch, withdraw
src/backend/router/project/       top/GET.ts — the ranking, filtered and sorted on the backend
src/workflows/                    keeps a moved article in its new project's ranking
src/widgets/article-votes/        the row under the article title
src/widgets/top-articles/         the project tab
src/widgets/shared/               mounting, and following the host's light/dark theme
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
