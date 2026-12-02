import React, {forwardRef, useEffect, useState} from 'react';
import Theme, {GLOBAL_DARK_CLASS_NAME, ThemeProvider} from '@jetbrains/ring-ui-built/components/global/theme';

/** The element ThemeProvider wraps the widget in. It only exists because ThemeProvider needs one. */
const Wrapper = forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(function Wrapper(props, ref) {
  return <div {...props} ref={ref as React.Ref<HTMLDivElement>}/>;
});

/**
 * The theme of the YouTrack page around the widget. The host signals it by putting
 * `ring-ui-theme-dark` on the widget's <body> — shortly *after* the widget has loaded, and again
 * whenever the user switches — so it is observed rather than read once. `Theme.AUTO` is not a
 * substitute: it follows the operating system, and a light-theme YouTrack on a dark OS would get a
 * dark widget.
 */
function useHostTheme(): Theme.DARK | Theme.LIGHT {
  const isDark = () => document.body.classList.contains(GLOBAL_DARK_CLASS_NAME);
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(isDark()));
    observer.observe(document.body, {attributes: true, attributeFilter: ['class']});
    return () => observer.disconnect();
  }, []);
  return dark ? Theme.DARK : Theme.LIGHT;
}

/**
 * Applies the host's theme to the whole <body>. Ring 7 needs its own variables class next to the
 * host's marker before its colour tokens turn dark, and its tooltips and popups render into portals
 * on the body, so the theme goes there rather than on the React root.
 */
export function HostTheme({children}: {children: React.ReactNode}) {
  return (
    <ThemeProvider theme={useHostTheme()} passToPopups target={document.body} WrapperComponent={Wrapper}>
      {children}
    </ThemeProvider>
  );
}
