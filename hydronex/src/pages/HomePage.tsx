import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Database, MapPin, Waves } from 'lucide-react';
import { useRouter } from '../router/useRouter';
import { ImageWithFallback } from '../components/site/ImageWithFallback';

const HERO_IMG = '/src/assets/images/aquanex_hero_smartcity_1796895051727.jpg';

const capabilities = [
  {
    title: 'Public monitoring observations',
    description:
      'Browse CPCB RTWQMS river-water quality measurements with station coordinates, source parameters, and the original observation timestamps.',
    Icon: Waves,
  },
  {
    title: 'Honest source coverage',
    description:
      'Filter across India and see which states and union territories are present in the current public dataset, including clear no-data states.',
    Icon: MapPin,
  },
  {
    title: 'Data provenance',
    description:
      'Distinguish when CPCB measured a value from when HydroNex retrieved it. Older and unavailable source data are not presented as live.',
    Icon: Database,
  },
];

export const HomePage: React.FC = () => {
  const { navigate } = useRouter();

  return (
    <div className="overflow-x-hidden">
      <section className="relative flex min-h-[620px] items-center overflow-hidden border-b border-[#203C58]/70">
        <div className="absolute inset-0">
          <ImageWithFallback
            src={HERO_IMG}
            alt="Concept illustration of water infrastructure at dusk"
            className="h-full w-full object-cover opacity-40"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#050816]/95 via-[#050816]/75 to-[#050816]/35" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#050816] via-transparent to-[#050816]/40" />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="relative mx-auto w-full max-w-[1280px] space-y-6 px-4 py-20 sm:px-6 lg:px-8"
        >
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
            <span className="h-px w-6 bg-[#00E5FF]" />
            Public water monitoring
          </div>
          <h1 className="max-w-3xl font-display text-4xl font-bold leading-tight tracking-tight text-[#F2F7FF] sm:text-5xl lg:text-6xl">
            Water observations with their source and timestamp attached.
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-[#C7D6EA] sm:text-lg">
            HydroNex currently displays publicly accessible CPCB river-monitoring observations,
            including water-quality parameters. It is not connected to municipal pipeline sensors
            or SCADA systems.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#367BFF] px-5 py-3 text-sm font-bold text-[#050816] hover:brightness-110"
            >
              Open monitoring dashboard
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/features')}
              className="rounded-lg border border-[#203C58] bg-[#091426]/80 px-5 py-3 text-sm font-medium text-[#F2F7FF] hover:border-[#00E5FF]/60"
            >
              See current coverage and limitations
            </button>
          </div>
          <div className="pt-3 text-xs text-[#91A6C2]">
            Public source update cadence is not guaranteed. Each measurement is labelled with its
            published timestamp.
          </div>
        </motion.div>
      </section>

      <section className="mx-auto max-w-[1280px] space-y-8 px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-2xl space-y-3">
          <div className="text-xs font-medium text-[#00E5FF]">What works today</div>
          <h2 className="font-display text-2xl font-bold text-[#F2F7FF] sm:text-3xl">
            Public observations, not synthetic utility telemetry
          </h2>
          <p className="text-sm leading-relaxed text-[#91A6C2]">
            The dashboard uses a FastAPI service to retrieve and cache CPCB data. No fabricated
            municipal pipes, stations, flow values, or incident counts are used in its operational
            view.
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {capabilities.map(({ title, description, Icon }) => (
            <article
              key={title}
              className="rounded-xl border border-[#203C58] bg-[#0D1B2E] p-6"
            >
              <Icon className="mb-4 h-5 w-5 text-[#00E5FF]" />
              <h3 className="font-display font-semibold text-[#F2F7FF]">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#91A6C2]">{description}</p>
            </article>
          ))}
        </div>
        <div className="rounded-xl border border-[#FFC247]/40 bg-[#FFC247]/5 p-5 text-sm leading-relaxed text-[#C7D6EA]">
          <strong className="text-[#F2F7FF]">Important limitation:</strong> river-water quality
          values are not municipal drinking-water safety certificates and do not provide pipe
          pressure, flow, asset locations, or leak detection.
        </div>
      </section>
    </div>
  );
};
