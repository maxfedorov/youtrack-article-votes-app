import React from 'react';
import ReactDOM from 'react-dom/client';
import '@jetbrains/ring-ui-built/components/style.css';
import {ControlsHeight, ControlsHeightContext} from '@jetbrains/ring-ui-built/components/global/controls-height';

import {HostTheme} from './theme-root';
import './theme.css';

/** Renders a widget with the host's theme and the control height it asks for. */
export function mount(App: React.ComponentType, height: ControlsHeight): void {
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <HostTheme>
        <ControlsHeightContext.Provider value={height}>
          <App/>
        </ControlsHeightContext.Provider>
      </HostTheme>
    </React.StrictMode>
  );
}
