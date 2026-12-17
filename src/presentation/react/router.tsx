import {
  Outlet,
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useParams,
  type RouterHistory,
} from '@tanstack/react-router';
import { useEffect, type ReactNode } from 'react';

import { ShellContext, type ShellDeps } from './deps';
import { GameScreen } from './GameScreen';
import { HelpScreen, NotFoundScreen, SettingsScreen, TitleScreen, WorldsScreen } from './screens';
import { setWorlds } from './stores';
import { FatalOverlay, ToastViewport } from './ui';

/**
 * Code-based hash routing. Hash history is required: base './', static
 * nginx/ngrok/file serving with no SPA fallback — `#/worlds` works from any
 * directory and survives reload/share.
 */

export const ROUTE_PATHS = ['/', '/worlds', '/game/$worldId', '/settings', '/help'] as const;

function RootLayout({ deps }: { deps: ShellDeps }): ReactNode {
  useEffect(() => {
    setWorlds(deps.session, deps.worlds.listWorlds());
    // Remove the static boot overlay once the shell has mounted.
    document.getElementById('boot')?.remove();
  }, [deps]);

  return (
    <ShellContext.Provider value={deps}>
      <Outlet />
      <ToastViewport />
      <FatalOverlay />
    </ShellContext.Provider>
  );
}

function GameRouteComponent(): ReactNode {
  const params = useParams({ strict: false }) as { worldId?: string };
  return <GameScreen worldId={params.worldId ?? ''} />;
}

export function createShellRouter(deps: ShellDeps, history: RouterHistory = createHashHistory()) {
  const rootRoute = createRootRoute({
    component: () => <RootLayout deps={deps} />,
    notFoundComponent: () => (
      <ShellContext.Provider value={deps}>
        <NotFoundScreen />
      </ShellContext.Provider>
    ),
  });

  const titleRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: TitleScreen });
  const worldsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/worlds', component: WorldsScreen });
  const gameRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/game/$worldId',
    component: GameRouteComponent,
  });
  const settingsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/settings',
    component: SettingsScreen,
  });
  const helpRoute = createRoute({ getParentRoute: () => rootRoute, path: '/help', component: HelpScreen });

  const routeTree = rootRoute.addChildren([titleRoute, worldsRoute, gameRoute, settingsRoute, helpRoute]);

  return createRouter({ routeTree, history });
}

export type ShellRouter = ReturnType<typeof createShellRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: ShellRouter;
  }
}
