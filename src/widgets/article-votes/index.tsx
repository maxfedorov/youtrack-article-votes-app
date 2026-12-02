import {ControlsHeight} from '@jetbrains/ring-ui-built/components/global/controls-height';

import {mount} from '../shared/mount';

import {App} from './app';
import './app.css';

// Ring's controls come in two heights, 24 and 28; the arrows sit beside a 28px rating, so M.
mount(App, ControlsHeight.M);
