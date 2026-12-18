import React, {memo, useCallback, useEffect, useRef, useState} from 'react';
import Button from '@jetbrains/ring-ui-built/components/button/button';
import LoaderInline from '@jetbrains/ring-ui-built/components/loader-inline/loader-inline';
import arrowUpIcon from '@jetbrains/icons/arrow-20px-up';
import arrowDownIcon from '@jetbrains/icons/arrow-20px-down';

import {createApi} from '@/api';

const host = await YTApp.register();
const api = createApi(host);

/** Both vote endpoints answer with the same shape, so there is one way to render a response. */
type VoteState = Awaited<ReturnType<typeof api.article.votes.GET>>;

type Direction = 1 | -1;

/**
 * The state the server is about to report, computed locally so the arrow reacts to the click
 * instead of to the round trip. Discarded if the request fails.
 */
function withVote(state: VoteState, vote: number): VoteState {
  const up = state.up - (state.myVote === 1 ? 1 : 0) + (vote === 1 ? 1 : 0);
  const down = state.down - (state.myVote === -1 ? 1 : 0) + (vote === -1 ? 1 : 0);
  return {up, down, score: up - down, myVote: vote, canVote: state.canVote};
}

function count(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}

/** The breakdown behind the single number, which is the one place either side is spelled out. */
function breakdown(state: VoteState): string {
  const share = Math.round((state.up / (state.up + state.down)) * 100);
  return `${count(state.up, 'upvote')} · ${count(state.down, 'downvote')} · ${share}% found it helpful`;
}

function hint(state: VoteState, direction: Direction): string {
  if (!state.canVote) {
    return 'Sign in to vote';
  }
  if (state.myVote === direction) {
    return 'Remove your vote';
  }
  return direction === 1 ? 'This article was helpful' : 'This article was not helpful';
}

/** The pill's class: neutral, or coloured by the reader's own vote. */
function classOf(myVote: number): string {
  if (myVote === 1) {
    return 'votes votes-up';
  }
  return myVote === -1 ? 'votes votes-down' : 'votes';
}

const AppComponent: React.FunctionComponent = () => {
  const [state, setState] = useState<VoteState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.article.votes.GET()
      .then(setState)
      .catch(() => {
        // Without this the loader would spin for good. The alert says what happened; the row
        // itself says only that there is nothing to show.
        setFailed(true);
        host.alert('Could not load the article rating.', 'error');
      });
  }, []);

  // The manifest asks for a row-sized iframe, but the host is free to give more; reporting what was
  // actually rendered keeps the article from growing a blank strip under its title.
  useEffect(() => {
    const element = row.current;
    if (element && typeof host.reportWidgetSize === 'function') {
      const height = Math.ceil(element.getBoundingClientRect().height);
      if (height > 0) {
        host.reportWidgetSize({width: element.scrollWidth, height});
      }
    }
  }, [state]);

  const cast = useCallback(async (direction: Direction) => {
    if (!state?.canVote) {
      return;
    }
    // Clicking the arrow you already hold withdraws the vote; clicking the other one switches it.
    // Either way it is a single value, so two votes of the same direction can never stack.
    const vote = state.myVote === direction ? 0 : direction;
    const rollback = state;

    setState(withVote(state, vote));
    setBusy(true);
    try {
      setState(await api.article.vote.POST({vote}));
    } catch {
      setState(rollback);
      host.alert('Your vote could not be saved.', 'error');
    } finally {
      setBusy(false);
    }
  }, [state]);

  if (!state) {
    return (
      <div className="row">
        {failed ? <span className="unavailable">{'Rating unavailable'}</span> : <LoaderInline/>}
      </div>
    );
  }

  const rated = state.up + state.down > 0;

  // One pill: up arrow, rating, down arrow. The pill takes the colour of the reader's own vote, so
  // their vote is visible at a glance. The rating is 0 before the first vote and keeps a fixed
  // width, so nothing moves when the first vote lands or the score gains a digit or a sign.
  return (
    <div className="row" ref={row}>
      <div className={classOf(state.myVote)}>
        <Button
          ghost
          className="arrow"
          icon={arrowUpIcon}
          aria-pressed={state.myVote === 1}
          disabled={!state.canVote || busy}
          title={hint(state, 1)}
          aria-label={hint(state, 1)}
          onClick={() => cast(1)}
        />
        {/* A native tooltip rather than Ring UI's: the widget is one row tall, and anything it
            draws below the number is cut off at the edge of the frame. */}
        <span className="score" title={rated ? breakdown(state) : 'Nobody has voted on this article yet'}>
          {state.score}
        </span>
        <Button
          ghost
          className="arrow"
          icon={arrowDownIcon}
          aria-pressed={state.myVote === -1}
          disabled={!state.canVote || busy}
          title={hint(state, -1)}
          aria-label={hint(state, -1)}
          onClick={() => cast(-1)}
        />
      </div>
    </div>
  );
};

export const App = memo(AppComponent);
