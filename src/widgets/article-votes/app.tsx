import React, {memo, useCallback, useEffect, useRef, useState} from 'react';
import Button from '@jetbrains/ring-ui-built/components/button/button';
import LoaderInline from '@jetbrains/ring-ui-built/components/loader-inline/loader-inline';
import {ControlsHeight, ControlsHeightContext} from '@jetbrains/ring-ui-built/components/global/controls-height';
import caretIcon from '@jetbrains/icons/caret-down-20px';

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
  return `${count(state.up, 'upvote')} · ${count(state.down, 'downvote')}`;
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

const AppComponent: React.FunctionComponent = () => {
  const [state, setState] = useState<VoteState | null>(null);
  const [busy, setBusy] = useState(false);
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.article.votes.GET()
      .then(setState)
      .catch(() => host.alert('Could not load the article rating.', 'error'));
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
      <div className="votes">
        <LoaderInline/>
      </div>
    );
  }

  // Before the first vote there is no rating to show. Saying so beats both a blank gap and a zero
  // nobody has earned — the reader can tell "nobody voted" from "the votes cancelled out".
  const rated = state.up + state.down > 0;

  return (
    // Ring's controls come in two heights, 24 and 28; M is the larger of them and is stated here
    // rather than inherited, so the whole widget is pinned to one height.
    <ControlsHeightContext.Provider value={ControlsHeight.M}>
      <div className="votes" ref={row}>
        {/* Solid carets rather than chevrons: at this size a stroked chevron reads as decoration,
            and the arrows are the control. The up one is the same asset turned over, so the pair
            cannot drift apart in weight. */}
        <Button
          ghost
          className="arrow arrow-up"
          icon={caretIcon}
          active={state.myVote === 1}
          disabled={!state.canVote || busy}
          title={hint(state, 1)}
          aria-label={hint(state, 1)}
          onClick={() => cast(1)}
        />
        {/* A native tooltip rather than Ring UI's: the widget is one row tall, and anything it
            draws below the number is cut off at the edge of the frame. */}
        {rated ? (
          <span
            className={state.score < 0 ? 'score score-negative' : 'score'}
            title={breakdown(state)}
          >{state.score}</span>
        ) : (
          <span className="score score-empty" title="Nobody has voted on this article yet">
            {'No votes'}
          </span>
        )}
        <Button
          ghost
          className="arrow"
          icon={caretIcon}
          active={state.myVote === -1}
          disabled={!state.canVote || busy}
          title={hint(state, -1)}
          aria-label={hint(state, -1)}
          onClick={() => cast(-1)}
        />
      </div>
    </ControlsHeightContext.Provider>
  );
};

export const App = memo(AppComponent);
