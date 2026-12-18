import React, { useCallback, useEffect, useState } from 'react';
import { AppRoute, NavigateOptions, RouterContext } from './router-context';
import { useRouter } from './useRouter';
export type { AppRoute } from './router-context';

const VALID_ROUTES: Set<string> = new Set([
  '/',
  '/about',
  '/features',
  '/technology',
  '/dashboard',
  '/contact',
]);

const ROUTE_TITLES: Record<AppRoute, string> = {
  '/': 'HydroNex — Public River-Water Monitoring',
  '/about': 'About HydroNex — Public River-Water Monitoring',
  '/features': 'Monitoring Features — HydroNex',
  '/technology': 'Data and Technology — HydroNex',
  '/dashboard': 'CPCB River-Water Monitoring — HydroNex',
  '/contact': 'Contact & Team — HydroNex',
};

function normalizeRoute(rawPath: string): AppRoute {
  const cleaned = rawPath.replace(/\/+$/, '') || '/';
  if (VALID_ROUTES.has(cleaned)) {
    return cleaned as AppRoute;
  }
  return '/';
}

export const RouterProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pathname, setPathname] = useState<AppRoute>(() =>
    normalizeRoute(window.location.pathname)
  );
  useEffect(() => {
    document.title = ROUTE_TITLES[pathname];
  }, [pathname]);

  useEffect(() => {
    const onPopState = () => {
      setPathname(normalizeRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: AppRoute, options?: NavigateOptions) => {
    const targetUrl = options?.hash ? `${to}#${options.hash}` : to;
    if (window.location.pathname + window.location.hash !== targetUrl) {
      window.history.pushState({ route: to }, '', targetUrl);
    }

    setPathname(to);

    if (options?.hash) {
      window.setTimeout(() => {
        const el = document.getElementById(options.hash!);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  return (
    <RouterContext.Provider
      value={{
        pathname,
        navigate,
      }}
    >
      {children}
    </RouterContext.Provider>
  );
};

interface RouteLinkProps extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: AppRoute;
  hash?: string;
}

export const RouteLink: React.FC<RouteLinkProps> = ({
  to,
  hash,
  onClick,
  children,
  ...rest
}) => {
  const { navigate } = useRouter();
  const href = hash ? `${to}#${hash}` : to;

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (
      e.defaultPrevented ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      e.button !== 0
    ) {
      return;
    }
    e.preventDefault();
    navigate(to, { hash });
  };

  return (
    <a href={href} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
};
