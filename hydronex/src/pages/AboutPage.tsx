import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Database, ShieldCheck, Waves } from 'lucide-react';
import { useRouter } from '../router/useRouter';

export const AboutPage: React.FC = () => {
  const { navigate } = useRouter();

  return (
    <div className="mx-auto max-w-[1100px] space-y-12 px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
      <motion.header
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-3xl space-y-5"
      >
        <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
          About HydroNex
        </div>
        <h1 className="font-display text-3xl font-bold leading-tight text-[#F2F7FF] sm:text-5xl">
          A transparent view of public water-monitoring data
        </h1>
        <p className="text-base leading-relaxed text-[#C7D6EA]">
          HydroNex retrieves publicly accessible river-monitoring observations, including
          water-quality parameters, published by CPCB RTWQMS and presents the source, station
          location, parameter, unit, and measured time. Public monitoring coverage varies by
          region and source availability.
        </p>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#367BFF] px-5 py-3 text-sm font-bold text-[#050816]"
        >
          Open the monitoring dashboard
          <ArrowRight className="h-4 w-4" />
        </button>
      </motion.header>

      <section className="grid gap-5 md:grid-cols-3">
        {[
          {
            title: 'Source-first',
            text: 'Measurements are attributed to CPCB RTWQMS, and source retrieval time is kept separate from the source measurement timestamp.',
            Icon: Database,
          },
          {
            title: 'Coverage-aware',
            text: 'The application shows the territories represented in the feed and gives an explicit no-data message when a selected territory is not covered.',
            Icon: Waves,
          },
          {
            title: 'No false operational claims',
            text: 'River observations are not presented as drinking-water safety assessments, municipal pipe telemetry, or HydroNex-owned sensor readings.',
            Icon: ShieldCheck,
          },
        ].map(({ title, text, Icon }) => (
          <article key={title} className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-6">
            <Icon className="mb-4 h-5 w-5 text-[#00E5FF]" />
            <h2 className="font-display font-semibold text-[#F2F7FF]">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#91A6C2]">{text}</p>
          </article>
        ))}
      </section>

      <section className="rounded-xl border border-[#FFC247]/40 bg-[#FFC247]/5 p-6">
        <h2 className="font-display text-lg font-semibold text-[#F2F7FF]">
          Not connected to municipal infrastructure
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#C7D6EA]">
          HydroNex has no authorized sensor or SCADA feed. Pipeline maps, hydraulic pressure and
          flow, leak alerts, remote controls, and utility incident workflows are therefore
          unavailable. Connecting those capabilities requires a verified data agreement and
          authorized provider credentials.
        </p>
      </section>
    </div>
  );
};
