import { createContext } from 'react';

export type AppRoute =
  | '/'
  | '/about'
  | '/features'
  | '/technology'
  | '/dashboard'
  | '/contact';

export interface NavigateOptions {
  hash?: string;
}

export interface RouterContextValue {
  pathname: AppRoute;
  navigate: (to: AppRoute, options?: NavigateOptions) => void;
}

export const RouterContext = createContext<RouterContextValue | null>(null);
