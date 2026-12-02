import React, {memo, useEffect, useMemo, useRef, useState} from 'react';
import Button from '@jetbrains/ring-ui-built/components/button/button';
import ButtonGroup from '@jetbrains/ring-ui-built/components/button-group/button-group';
import Heading, {Levels} from '@jetbrains/ring-ui-built/components/heading/heading';
import Link from '@jetbrains/ring-ui-built/components/link/link';
import LoaderInline from '@jetbrains/ring-ui-built/components/loader-inline/loader-inline';
import Pager from '@jetbrains/ring-ui-built/components/pager/pager';
import Selection from '@jetbrains/ring-ui-built/components/table/selection';
import Table from '@jetbrains/ring-ui-built/components/table/table';
import Text from '@jetbrains/ring-ui-built/components/text/text';
import updateIcon from '@jetbrains/icons/update';

import {createApi} from '@/api';

const host = await YTApp.register();
const api = createApi(host);

/** Rows on one page of the table. */
const PAGE_SIZE = 20;

/** Which ranking the tab is showing. */
type Order = 'desc' | 'asc' | 'votes' | 'trending';

/**
 * Each answers a different question: the top is what to point a reader at, the bottom is what to go
 * and rewrite, the most-voted list is what people actually read, whatever they thought of it, and
 * trending is what readers like now rather than what they liked once. The backend ranks all four,
 * so this is a query parameter, not four endpoints.
 */
const ORDERS: {id: Order; label: string; hint: string}[] = [
  {id: 'desc', label: 'Highest rated', hint: 'Best rated first'},
  {id: 'asc', label: 'Lowest rated', hint: 'Worst rated first: the articles to rewrite'},
  {id: 'votes', label: 'Most voted', hint: 'Most votes first, whatever the verdict'},
  {id: 'trending', label: 'Trending', hint: 'Recent votes count more: a vote loses half its weight every 30 days'}
];

/**
 * Widgets are served from their own origin, so links need the YouTrack base URL. The host hands it
 * over, context path included; the referrer is only the fallback for a host that does not.
 */
const youtrackUrl = (YTApp.baseUrl || document.referrer.split(/\/(issue|articles|dashboard|admin|projects|users|settings)/)[0])
  .replace(/\/$/, '');

type RatedArticle = Awaited<ReturnType<typeof api.project.top.GET>>['articles'][number];

type Title = {idReadable: string; summary: string};

/** A ranked article once its title has been resolved through the REST API. */
type Row = RatedArticle & Title;

/**
 * Reads the title of one ranked article. The backend returns nothing but an ID and numbers, so the
 * display text is fetched with the reader's own credentials — an article they may not read answers
 * 404 here and drops out of the list.
 */
async function fetchTitle(articleId: string): Promise<Title | null> {
  try {
    const article = await host.fetchYouTrack(`articles/${articleId}`, {
      query: {fields: 'idReadable,summary'}
    }) as {idReadable?: string; summary?: string} | null;

    if (!article?.idReadable) {
      return null;
    }
    return {idReadable: article.idReadable, summary: article.summary || article.idReadable};
  } catch {
    // Removed, or no longer readable, since the ranking was computed.
    return null;
  }
}

/**
 * Resolves the titles of one page in parallel. Titles already seen come from the cache, so paging
 * back, or switching to an order already viewed, fetches only what is new. The backend has already
 * dropped what the reader may not open, so a row goes missing here only if its article was removed
 * since the ranking was computed.
 */
async function resolveRows(ranked: RatedArticle[], cache: Map<string, Title | null>): Promise<Row[]> {
  const titles = await Promise.all(ranked.map(async rated => {
    if (!cache.has(rated.articleId)) {
      cache.set(rated.articleId, await fetchTitle(rated.articleId));
    }
    return cache.get(rated.articleId) ?? null;
  }));
  return ranked.flatMap((rated, i) => {
    const title = titles[i];
    return title ? [{...rated, ...title}] : [];
  });
}

function articleUrl(row: Row): string {
  return `${youtrackUrl}/articles/${row.idReadable}`;
}

/** Share of the votes that are upvotes, the number a reader compares across rows of any size. */
function helpful(row: Row): string {
  const total = row.up + row.down;
  return total === 0 ? '—' : `${Math.round((row.up / total) * 100)}%`;
}

/**
 * The ranking only contains articles somebody voted on, so a zero here means every vote was
 * withdrawn between the tally and this render. Say so in the same words the article widget uses.
 */
function breakdown(row: Row): string {
  if (row.up + row.down === 0) {
    return 'No votes';
  }
  return `${row.up} up · ${row.down} down`;
}

function subtitle(total: number, order: Order): string {
  if (total === 0) {
    return order === 'trending'
      ? 'No article here has been upvoted recently.'
      : 'Nobody has voted on an article in this project yet.';
  }
  const plural = total === 1 ? '' : 's';
  // Trending lists only part of the voted articles, so its count says which part. The other orders
  // list them all, and which ranking is on display is the toggle's job to say.
  return order === 'trending'
    ? `${total} article${plural} upvoted recently`
    : `${total} voted article${plural}`;
}

type Ranking = {rows: Row[]; total: number};

const AppComponent: React.FunctionComponent = () => {
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [loading, setLoading] = useState(true);
  const [order, setOrder] = useState<Order>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  // Bumped by the refresh button. Part of the effect's dependencies, so a refresh is just a rerun.
  const [revision, setRevision] = useState(0);
  const titles = useRef(new Map<string, Title | null>());
  const page = useRef<HTMLDivElement>(null);

  // The effect only reads; every state change it makes happens after an await. A request that is
  // overtaken — the order flipped again before the first answer came back — is discarded rather
  // than allowed to paint the wrong ranking over the right one.
  useEffect(() => {
    let current = true;
    const offset = (currentPage - 1) * PAGE_SIZE;
    api.project.top.GET({limit: String(PAGE_SIZE), offset: String(offset), order})
      .then(async top => {
        const rows = await resolveRows(top.articles, titles.current);
        if (current) {
          setRanking({rows, total: top.total});
        }
      })
      .catch(() => {
        if (current) {
          host.alert('Could not load the article rating.', 'error');
          setRanking(previous => previous ?? {rows: [], total: 0});
        }
      })
      .finally(() => {
        if (current) {
          setLoading(false);
        }
      });
    return () => {
      current = false;
    };
  }, [order, currentPage, revision]);

  // The tab gets the height the manifest asked for; reporting the rendered height lets a long list
  // use the page instead of scrolling inside a fixed box.
  useEffect(() => {
    const element = page.current;
    if (element && typeof host.reportWidgetSize === 'function') {
      const height = Math.ceil(element.getBoundingClientRect().height);
      if (height > 0) {
        // Echo back the width the host already gave us. Reporting the *content* width instead lets a
        // long article title widen the frame past the page, which pushes the rating columns out of
        // sight — the numbers are the point of the tab, so the title is what gets truncated.
        host.reportWidgetSize({width: element.clientWidth, height});
      }
    }
  }, [ranking]);

  const chooseOrder = (next: Order) => {
    if (next !== order) {
      setLoading(true);
      setCurrentPage(1);
      setOrder(next);
    }
  };

  const refresh = () => {
    // A vote cast since the last load may have changed what is readable, and titles may have been
    // edited, so a refresh starts from an empty cache.
    titles.current.clear();
    setLoading(true);
    setRevision(value => value + 1);
  };

  const openPage = (next: number) => {
    if (next !== currentPage) {
      setLoading(true);
      setCurrentPage(next);
    }
  };

  const columns = useMemo(() => [
    {
      id: 'id',
      title: 'ID',
      className: 'cell-id',
      getValue: (row: Row) => (
        <Link href={articleUrl(row)} target="_blank">{row.idReadable}</Link>
      )
    },
    {
      id: 'article',
      title: 'Article',
      className: 'cell-article',
      getValue: (row: Row) => (
        <Link href={articleUrl(row)} target="_blank" title={row.summary}>{row.summary}</Link>
      )
    },
    {
      id: 'score',
      title: 'Rating',
      rightAlign: true,
      className: 'cell-rating',
      // A negative rating is information, not an error: it recedes, as it does under the article.
      getValue: (row: Row) => <span className={row.score < 0 ? 'rating rating-negative' : 'rating'}>{row.score}</span>
    },
    {
      id: 'helpful',
      title: 'Helpful',
      rightAlign: true,
      className: 'cell-helpful',
      getValue: (row: Row) => <span title="Share of votes that are upvotes">{helpful(row)}</span>
    },
    {
      id: 'votes',
      title: 'Votes',
      rightAlign: true,
      className: 'cell-votes',
      getValue: (row: Row) => <Text info>{breakdown(row)}</Text>
    }
  ], []);

  const rows = ranking?.rows;
  const total = ranking?.total ?? 0;
  const selection = useMemo(
    () => new Selection<Row>({data: rows ?? [], getKey: row => row.articleId}),
    [rows]
  );

  return (
    <div className="page" ref={page}>
      <div className="header">
        <div className="titles">
          <Heading level={Levels.H2}>Article ratings</Heading>
          <Text info>{subtitle(total, order)}</Text>
        </div>
        <div className="actions">
          <ButtonGroup>
            {ORDERS.map(option => (
              <Button
                key={option.id}
                active={order === option.id}
                disabled={loading}
                title={option.hint}
                onClick={() => chooseOrder(option.id)}
              >{option.label}</Button>
            ))}
          </ButtonGroup>
          <Button
            icon={updateIcon}
            loader={loading}
            disabled={loading}
            title="Refresh"
            aria-label="Refresh"
            onClick={refresh}
          />
        </div>
      </div>

      {rows === undefined && <div className="placeholder"><LoaderInline/></div>}

      {/* A header row over nothing reads as a broken table, so an empty ranking says what to do. */}
      {rows?.length === 0 && (
        <div className="placeholder">
          <Text info>{'Open any article in this project and use the arrows under its title to rate it.'}</Text>
        </div>
      )}

      {!!rows?.length && (
        <Table
          data={rows}
          columns={columns}
          selection={selection}
          selectable={false}
          getItemKey={row => row.articleId}
          loading={loading}
          draggable={false}
        />
      )}

      {/* Ring's own pager, the one YouTrack's tables use, so paging here works like paging there. */}
      {total > PAGE_SIZE && (
        <Pager
          className="pager"
          total={total}
          currentPage={currentPage}
          pageSize={PAGE_SIZE}
          visiblePagesLimit={5}
          disablePageSizeSelector
          loader={loading}
          onPageChange={openPage}
        />
      )}
    </div>
  );
};

export const App = memo(AppComponent);
