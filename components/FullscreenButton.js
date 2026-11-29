import { useEffect, useState } from 'react';
import { webApp } from '../lib/client/telegram.js';
import { Icon } from './ui.js';

// Telegram on computers opens Mini Apps in a small window. Phones are not offered this.
const COMPUTERS = ['macos', 'tdesktop', 'weba', 'webk', 'web', 'unigram'];

export default function FullscreenButton() {
  const [state, setState] = useState({ offered: false, full: false });

  useEffect(() => {
    const app = webApp();
    if (!app?.initData || !app.isVersionAtLeast('8.0') || !COMPUTERS.includes(app.platform)) return undefined;
    const update = () => setState({ offered: true, full: Boolean(app.isFullscreen) });
    // Hidden if this Telegram app turns out not to support it.
    const failed = (event) => {
      if (event?.error === 'UNSUPPORTED') setState({ offered: false, full: false });
    };
    update();
    app.onEvent('fullscreenChanged', update);
    app.onEvent('fullscreenFailed', failed);
    return () => {
      app.offEvent('fullscreenChanged', update);
      app.offEvent('fullscreenFailed', failed);
    };
  }, []);

  if (!state.offered) return null;
  return (
    <button className="round fullscreen" aria-label={state.full ? 'Exit full screen' : 'Full screen'}
      title={state.full ? 'Exit full screen' : 'Full screen'}
      onClick={() => (state.full ? webApp().exitFullscreen() : webApp().requestFullscreen())}>
      <Icon name={state.full ? 'fullscreen_exit' : 'fullscreen'} size={20} />
    </button>
  );
}
