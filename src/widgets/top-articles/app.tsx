import React, {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import Button from '@jetbrains/ring-ui-built/components/button/button';
import ButtonGroup from '@jetbrains/ring-ui-built/components/button-group/button-group';
import Heading, {Levels} from '@jetbrains/ring-ui-built/components/heading/heading';
import Link from '@jetbrains/ring-ui-built/components/link/link';
import LoaderInline from '@jetbrains/ring-ui-built/components/loader-inline/loader-inline';
import Selection from '@jetbrains/ring-ui-built/components/table/selection';
import Table from '@jetbrains/ring-ui-built/components/table/table';
import Text from '@jetbrains/ring-ui-built/components/text/text';
import updateIcon from '@jetbrains/icons/update';

import {createApi} from '@/api';

const host = await YTApp.register();
const api = createApi(host);

/** How many rows the tab displays. */
const PAGE_SIZE = 20;
/**
 * How many the backend is asked for. The extra rows are spares: an article can be removed, or stop
 * being readable, between the ranking and the moment its title is fetched, and a spare then keeps
 * the page full instead of leaving a hole in it.
 */
const CANDIDATE_SIZE = 30;

/** Which end of the ranking the tab is showing. */
type Order = 'desc' | 'asc';

/**
 * Both ends are useful, and for different reasons: the top is what to point a reader at, the bottom
 * is what to go and rewrite. The backend ranks either way, so this is a query parameter, not a
 * second endpoint.
 */
const ORDERS: {id: Order; label: string; hint: string}[] = [
  {id: 'desc', label: 'Highest rated', hint: 'Best rated first'},
  {id: 'asc', label: 'Lowest rated', hint: 'Worst rated first'}
];

/** Widgets are served from their own origin, so the YouTrack base URL comes from the referrer. */
const youtrackUrl = document.referrer.split(/\/(issue|articles|dashboard|admin|projects|users|settings)/)[0];

type RatedArticle = Awaited<ReturnType<typeof api.project.top.GET>>['articles'][number];

/** A ranked article once its title has been resolved through the REST API. */
type Row = RatedArticle & {idReadable: string; summary: string};

/**
 * Reads the title of one ranked article. The backend returns nothing but an ID and numbers, so the
 * display text is fetched with the reader's own credentials — an article they may not read answers
 * 404 here and drops out of the list.
 */
async function resolveTitle(rated: RatedArticle): Promise<Row | null> {
  try {
    const article = await host.fetchYouTrack(`articles/${rated.articleId}`, {
      query: {fields: 'idReadable,summary'}
    }) as {idReadable?: string; summary?: string} | null;

    if (!article?.idReadable) {
      return null;
    }
    return {...rated, idReadable: article.idReadable, summary: article.summary || article.idReadable};
  } catch {
    // Removed, or no longer readable, since the ranking was computed.
    return null;
  }
}

/**
 * Resolves titles a page at a time, in parallel, reaching for the spare candidates only when
 * something dropped out — so the common case is exactly one round of `PAGE_SIZE` requests.
 */
async function resolveRows(candidates: RatedArticle[]): Promise<Row[]> {
  const rows: Row[] = [];
  let next = 0;

  while (rows.length < PAGE_SIZE && next < candidates.length) {
    const batch = candidates.slice(next, next + (PAGE_SIZE - rows.length));
    next += batch.length;
    const resolved = await Promise.all(batch.map(resolveTitle));
    resolved.forEach(row => {
      if (row) {
        rows.push(row);
      }
    });
  }

  return rows;
}

function articleUrl(row: Row): string {
  return `${youtrackUrl}/articles/${row.idReadable}`;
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

function subtitle(total: number, shown: number): string {
  if (total === 0) {
    return 'Nobody has voted on an article in this project yet.';
  }
  const voted = `${total} voted article${total === 1 ? '' : 's'}`;
  // Which end is on display is the toggle's job to say, so the count stays neutral about it.
  return shown < total ? `Showing ${shown} of ${voted}` : voted;
}

const AppComponent: React.FunctionComponent = () => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [order, setOrder] = useState<Order>('desc');
  const page = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const top = await api.project.top.GET({limit: String(CANDIDATE_SIZE), order});
      setTotal(top.total);
      setRows(await resolveRows(top.articles));
    } catch {
      host.alert('Could not load the article rating.', 'error');
      setRows(current => current ?? []);
    } finally {
      setLoading(false);
    }
  }, [order]);

  // `load` swallows its own failures, so there is nothing here left to reject. It changes identity
  // with the chosen order, which is what reloads the list when the toggle is flipped.
  useEffect(() => {
    load();
  }, [load]);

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
  }, [rows]);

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
      getValue: (row: Row) => <span className="rating">{row.score}</span>
    },
    {
      id: 'votes',
      title: 'Votes',
      rightAlign: true,
      className: 'cell-votes',
      getValue: (row: Row) => <Text info>{breakdown(row)}</Text>
    }
  ], []);

  const selection = useMemo(
    () => new Selection<Row>({data: rows ?? [], getKey: row => row.articleId}),
    [rows]
  );

  return (
    <div className="page" ref={page}>
      <div className="header">
        <div className="titles">
          <Heading level={Levels.H2}>Article ratings</Heading>
          <Text info>{subtitle(total, rows?.length ?? 0)}</Text>
        </div>
        <div className="actions">
          <ButtonGroup>
            {ORDERS.map(option => (
              <Button
                key={option.id}
                active={order === option.id}
                disabled={loading}
                title={option.hint}
                onClick={() => setOrder(option.id)}
              >{option.label}</Button>
            ))}
          </ButtonGroup>
          <Button
            icon={updateIcon}
            loader={loading}
            disabled={loading}
            title="Refresh"
            onClick={() => {
              load();
            }}
          />
        </div>
      </div>

      {rows === null ? (
        <div className="placeholder"><LoaderInline/></div>
      ) : (
        <Table
          data={rows}
          columns={columns}
          selection={selection}
          selectable={false}
          getItemKey={row => row.articleId}
          loading={loading}
          draggable={false}
          renderEmpty={() => (
            <div className="placeholder">
              <Text info>{'No votes yet'}</Text>
            </div>
          )}
        />
      )}
    </div>
  );
};

export const App = memo(AppComponent);
