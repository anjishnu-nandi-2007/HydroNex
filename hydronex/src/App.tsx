import React, { lazy, Suspense } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { SiteLayout } from './components/site/SiteLayout';
import { RouterProvider } from './router/RouterContext';
import { useRouter } from './router/useRouter';

const PublicDataDashboard = lazy(() =>
  import('./components/dashboard/PublicDataDashboard').then(({ PublicDataDashboard }) => ({
    default: PublicDataDashboard,
  }))
);
const AboutPage = lazy(() =>
  import('./pages/AboutPage').then(({ AboutPage }) => ({ default: AboutPage }))
);
const ContactPage = lazy(() =>
  import('./pages/ContactPage').then(({ ContactPage }) => ({ default: ContactPage }))
);
const FeaturesPage = lazy(() =>
  import('./pages/FeaturesPage').then(({ FeaturesPage }) => ({ default: FeaturesPage }))
);
const HomePage = lazy(() =>
  import('./pages/HomePage').then(({ HomePage }) => ({ default: HomePage }))
);
const TechnologyPage = lazy(() =>
  import('./pages/TechnologyPage').then(({ TechnologyPage }) => ({
    default: TechnologyPage,
  }))
);

const PageLoading: React.FC = () => (
  <div className="flex min-h-[50vh] items-center justify-center bg-[#050816] text-sm text-[#91A6C2]">
    Loading HydroNex…
  </div>
);

interface RouteErrorBoundaryState {
  hasError: boolean;
}

class RouteErrorBoundary extends React.Component<
  { children: React.ReactNode },
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): RouteErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('HydroNex page failed to render.', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-[#050816] px-4 text-[#F2F7FF]">
          <div className="max-w-lg rounded-xl border border-[#FF416C]/40 bg-[#0D1B2E] p-6">
            <h1 className="font-display text-lg font-semibold">This page could not be displayed</h1>
            <p className="mt-2 text-sm text-[#91A6C2]">
              Reload the page to try again. If the problem persists, check the browser console.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#050816]"
            >
              Reload page
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}

const AppRouterView: React.FC = () => {
  const { pathname } = useRouter();

  if (pathname === '/dashboard') {
    return <PublicDataDashboard />;
  }

  let Page = HomePage;
  switch (pathname) {
    case '/about':
      Page = AboutPage;
      break;
    case '/features':
      Page = FeaturesPage;
      break;
    case '/technology':
      Page = TechnologyPage;
      break;
    case '/contact':
      Page = ContactPage;
      break;
  }

  return (
    <MotionConfig reducedMotion="user">
      <SiteLayout>
        <AnimatePresence mode="wait">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          >
            <Page />
          </motion.div>
        </AnimatePresence>
      </SiteLayout>
    </MotionConfig>
  );
};

export default function App() {
  return (
    <RouteErrorBoundary>
      <RouterProvider>
        <Suspense fallback={<PageLoading />}>
          <AppRouterView />
        </Suspense>
      </RouterProvider>
    </RouteErrorBoundary>
  );
}
