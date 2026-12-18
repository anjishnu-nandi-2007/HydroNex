import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { AppRoute, RouteLink } from '../../router/RouterContext';
import { useRouter } from '../../router/useRouter';
import { HydroNexLogoMark } from './HydroNexLogoMark';

const NAV_LINKS: { label: string; to: AppRoute }[] = [
  { label: 'Home', to: '/' },
  { label: 'About', to: '/about' },
  { label: 'Features', to: '/features' },
  { label: 'Technology', to: '/technology' },
  { label: 'Dashboard', to: '/dashboard' },
  { label: 'Contact', to: '/contact' },
];

export const SiteLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname, navigate } = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-[#050816] text-[#F2F7FF]">
      {/* SECTION A: Sticky Commercial Navigation Bar */}
      <header className="sticky top-0 z-40 h-16 bg-[#050816]/88 backdrop-blur-lg border-b border-[#203C58]/80">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
          {/* Brand Zone */}
          <RouteLink
            to="/"
            onClick={() => setMobileOpen(false)}
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 group"
          >
            <HydroNexLogoMark size={30} />
            <span className="font-display text-lg font-bold tracking-tight text-[#F2F7FF]">
              Hydro<span className="text-[#00E5FF]">Nex</span>
            </span>
          </RouteLink>

          {/* Desktop Navigation Links */}
          <nav
            aria-label="Primary website navigation"
            className="hidden lg:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_LINKS.map((link) => {
              const active = pathname === link.to;
              return (
                <RouteLink
                  key={link.to}
                  to={link.to}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                    active ? 'text-[#00E5FF]' : 'text-[#91A6C2] hover:text-[#F2F7FF]'
                  }`}
                >
                  {link.label}
                  {active && (
                    <motion.span
                      layoutId="hydronex-site-nav-underline"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#00E5FF]"
                    />
                  )}
                </RouteLink>
              );
            })}
          </nav>

          {/* Primary Action + Mobile Menu Trigger */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                navigate('/dashboard');
              }}
              className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#367BFF] text-[#050816] font-display text-xs font-bold tracking-tight hover:brightness-110 transition-all shadow-[0_0_20px_rgba(0,229,255,0.22)] cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Launch Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="lg:hidden w-10 h-10 rounded-lg border border-[#203C58] bg-[#091426] flex items-center justify-center text-[#F2F7FF] hover:border-[#00E5FF]/60 transition-colors cursor-pointer"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Responsive Mobile Menu Drawer */}
        <AnimatePresence>
          {mobileOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="lg:hidden overflow-hidden bg-[#091426]/98 border-b border-[#203C58] backdrop-blur-xl"
            >
              <nav className="px-4 py-4 space-y-1">
                {NAV_LINKS.map((link) => {
                  const active = pathname === link.to;
                  return (
                    <RouteLink
                      key={link.to}
                      to={link.to}
                      onClick={() => setMobileOpen(false)}
                      className={`block px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#00E5FF]/12 text-[#00E5FF]'
                          : 'text-[#91A6C2] hover:text-[#F2F7FF] hover:bg-[#0D1B2E]'
                      }`}
                    >
                      {link.label}
                    </RouteLink>
                  );
                })}
                <div className="pt-3 mt-2 border-t border-[#203C58]">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      navigate('/dashboard');
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#367BFF] text-[#050816] font-display text-sm font-bold cursor-pointer"
                  >
                    <span>Launch Dashboard</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </nav>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Main Page Content */}
      <main className="flex-1">{children}</main>

      {/* SECTION I: Commercial Footer */}
      <footer className="bg-[#070E1F] border-t border-[#203C58]/80">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10">
            {/* Brand & Description */}
            <div className="lg:col-span-4 space-y-4">
              <RouteLink to="/" className="inline-flex items-center gap-2.5">
                <HydroNexLogoMark size={30} />
                <span className="font-display text-lg font-bold tracking-tight text-[#F2F7FF]">
                  Hydro<span className="text-[#00E5FF]">Nex</span>
                </span>
              </RouteLink>
              <p className="text-sm text-[#91A6C2] leading-relaxed max-w-sm">
                Public river-water quality observations with source attribution, measurement timestamps, and transparent regional coverage.
              </p>
            </div>

            {/* Quick Navigation */}
            <div className="lg:col-span-2 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#F2F7FF]">Navigation</h3>
              <ul className="space-y-2 text-sm text-[#91A6C2]">
                {NAV_LINKS.map((item) => (
                  <li key={item.to}>
                    <RouteLink
                      to={item.to}
                      className="hover:text-[#00E5FF] transition-colors"
                    >
                      {item.label}
                    </RouteLink>
                  </li>
                ))}
              </ul>
            </div>

            {/* Platform Features */}
            <div className="lg:col-span-3 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#F2F7FF]">Current monitoring</h3>
              <ul className="space-y-2 text-sm text-[#91A6C2]">
                <li>
                  <RouteLink
                    to="/dashboard"
                    className="hover:text-[#00E5FF] transition-colors"
                  >
                    CPCB river observations
                  </RouteLink>
                </li>
                <li>
                  <RouteLink
                    to="/features"
                    className="hover:text-[#00E5FF] transition-colors"
                  >
                    Coverage and limitations
                  </RouteLink>
                </li>
              </ul>
            </div>

            {/* Technology Information */}
            <div className="lg:col-span-3 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#F2F7FF]">Technology</h3>
              <ul className="space-y-2 text-sm text-[#91A6C2]">
                <li>React 19 + TypeScript Architecture</li>
                <li>React Leaflet station map</li>
                <li>FastAPI public-data adapter</li>
                <li>CPCB RTWQMS attribution</li>
                <li>
                  <RouteLink
                    to="/technology"
                    className="text-[#00E5FF] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Explore full architecture</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </RouteLink>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-12 pt-6 border-t border-[#203C58]/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#91A6C2]">
            <span>© {new Date().getFullYear()} HydroNex public river-water monitoring.</span>
            <div className="flex items-center gap-4">
              <RouteLink to="/about" className="hover:text-[#F2F7FF] transition-colors">
                Project Overview
              </RouteLink>
              <span aria-hidden="true">·</span>
              <RouteLink to="/technology" className="hover:text-[#F2F7FF] transition-colors">
                Architecture
              </RouteLink>
              <span aria-hidden="true">·</span>
              <RouteLink to="/contact" className="hover:text-[#F2F7FF] transition-colors">
                Team & Contact
              </RouteLink>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
