import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Database, MapPin, Waves } from 'lucide-react';
import { useRouter } from '../router/useRouter';

const currentFeatures = [
  {
    title: 'CPCB river observations',
    description:
      'Retrieve CPCB RTWQMS station observations and show their published parameter, value, unit, station, and observation timestamp.',
    Icon: Waves,
  },
  {
    title: 'Source-verified mapping',
    description:
      'Plot only station coordinates supplied by the public source. No fictional municipal pipelines or monitoring sites are drawn.',
    Icon: MapPin,
  },
  {
    title: 'Coverage and freshness',
    description:
      'Review current source coverage by state or union territory, the last API retrieval, and whether the latest observation is current or stale.',
    Icon: Database,
  },
];

export const FeaturesPage: React.FC = () => {
  const { navigate } = useRouter();

  return (
    <div className="mx-auto max-w-[1100px] space-y-12 px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
      <motion.header
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-3xl space-y-4"
      >
        <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
          Current capabilities
        </div>
        <h1 className="font-display text-3xl font-bold text-[#F2F7FF] sm:text-5xl">
          Public monitoring data, clearly labelled
        </h1>
        <p className="text-base leading-relaxed text-[#91A6C2]">
          The operational dashboard is backed by the FastAPI service and CPCB RTWQMS public
          observations. The source controls its publication cadence; HydroNex does not claim a
          guaranteed real-time service level.
        </p>
      </motion.header>

      <section className="grid gap-5 md:grid-cols-3">
        {currentFeatures.map(({ title, description, Icon }) => (
          <article key={title} className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-6">
            <Icon className="mb-4 h-5 w-5 text-[#00E5FF]" />
            <h2 className="font-display font-semibold text-[#F2F7FF]">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#91A6C2]">{description}</p>
          </article>
        ))}
      </section>

      <section className="rounded-xl border border-[#FFC247]/40 bg-[#FFC247]/5 p-6">
        <h2 className="font-display text-lg font-semibold text-[#F2F7FF]">
          Not available without an authorized utility source
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#C7D6EA]">
          Municipal pipeline GIS, flow and pressure telemetry, SCADA controls, leak detection,
          incident workflows,           drinking-water safety certification, pipeline telemetry, and SCADA controls are
          not part of this public river-monitoring integration.
        </p>
      </section>

      <button
        type="button"
        onClick={() => navigate('/dashboard')}
        className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#367BFF] px-5 py-3 text-sm font-bold text-[#050816]"
      >
        Open the monitoring dashboard
        <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );
};
