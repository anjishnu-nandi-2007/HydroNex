import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, CheckCircle2, Mail, MapPin, Send, Users } from 'lucide-react';
import { submitInquiry } from '../services/publicMonitoringApi';
import { useRouter } from '../router/useRouter';

const PROJECT_ROLES = [
  {
    role: 'Public monitoring',
    focus: 'CPCB RTWQMS river-water observations, station coverage, source attribution, and measurement timestamps.',
  },
  {
    role: 'Feedback and questions',
    focus: 'Send a question about the public data, dashboard behavior, or documented source limitations.',
  },
];

export const ContactPage: React.FC = () => {
  const { navigate } = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [topic, setTopic] = useState('Dashboard question');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMsg = message.trim();

    if (!trimmedName) {
      setError('Please enter your name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (trimmedMsg.length < 10) {
      setError('Please include a brief message (at least 10 characters).');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await submitInquiry({
        name: trimmedName,
        email: trimmedEmail,
        organization: organization.trim() || null,
        topic,
        message: trimmedMsg,
      });
      setSubmitted(true);
    } catch (requestError: unknown) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to record your inquiry. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setName('');
    setEmail('');
    setOrganization('');
    setTopic('Dashboard question');
    setMessage('');
    setError(null);
    setSubmitted(false);
  };

  return (
    <div className="py-16 lg:py-20">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="max-w-3xl space-y-4"
        >
          <div className="text-xs font-medium text-[#00E5FF]">Project &amp; Team Information</div>
          <h1
            className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-[#F2F7FF] tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Connect with the HydroNex Engineering Team
          </h1>
          <p className="text-base text-[#91A6C2] leading-relaxed">
            Ask a question about the public river-monitoring dashboard or its CPCB data source.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Project & Team Overview */}
          <div className="lg:col-span-5 space-y-6">
            <div className="p-6 rounded-xl bg-[#0D1B2E] border border-[#203C58] space-y-4">
              <div className="flex items-center gap-2.5 text-sm font-display font-semibold text-[#F2F7FF]">
                <Users className="w-4 h-4 text-[#00E5FF]" />
                <span>Engineering Focus Areas</span>
              </div>
              <div className="space-y-4">
                {PROJECT_ROLES.map((item) => (
                  <div
                    key={item.role}
                    className="pt-3 first:pt-0 border-t first:border-t-0 border-[#203C58]/70"
                  >
                    <h2 className="text-sm font-semibold text-[#F2F7FF]">{item.role}</h2>
                    <p className="text-xs text-[#91A6C2] mt-1 leading-relaxed">{item.focus}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-6 rounded-xl bg-[#091426] border border-[#203C58] space-y-3 text-xs text-[#91A6C2]">
              <div className="flex items-center gap-2.5 text-[#F2F7FF]">
                <MapPin className="w-4 h-4 text-[#00F5C4] shrink-0" />
                <span>Coverage: varies by the current CPCB public feed</span>
              </div>
              <div className="flex items-center gap-2.5 text-[#F2F7FF]">
                <Mail className="w-4 h-4 text-[#00E5FF] shrink-0" />
                <span>Inquiries are stored by the HydroNex backend</span>
              </div>
              <p className="pt-2 border-t border-[#203C58]/70 leading-relaxed">
                Submissions are stored for the configured retention period (90 days by default),
                then automatically deleted. No email is sent; please do not include passwords,
                health details, or other sensitive information.
              </p>
            </div>

            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0D1B2E] border border-[#00E5FF]/50 hover:bg-[#00E5FF]/12 text-sm font-semibold text-[#00E5FF] transition-colors cursor-pointer"
            >
              <span>Launch Public Monitoring Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Right: Validated Contact Form */}
          <div className="lg:col-span-7 p-6 sm:p-8 rounded-xl bg-[#0D1B2E] border border-[#203C58]">
            {submitted ? (
              <div className="py-10 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-[#00E68A]/15 border border-[#00E68A]/45 flex items-center justify-center mx-auto text-[#00E68A]">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h2 className="font-display text-xl font-bold text-[#F2F7FF]">
                  Inquiry recorded
                </h2>
                <p className="text-sm text-[#91A6C2] max-w-md mx-auto leading-relaxed">
                  Thank you, <strong className="text-[#F2F7FF]">{name}</strong>. Your message regarding{' '}
                  <strong className="text-[#00E5FF]">{topic}</strong> has been saved to the inquiry database. No email was sent.
                </p>
                <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-4 py-2 rounded-lg bg-[#091426] border border-[#203C58] hover:border-[#00E5FF]/50 text-xs font-medium text-[#F2F7FF] cursor-pointer"
                  >
                    Send Another Message
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/dashboard')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#367BFF] text-[#050816] font-display text-xs font-bold cursor-pointer"
                  >
                    <span>Explore Dashboard</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                noValidate
                aria-describedby="inquiry-privacy-notice"
                className="space-y-5"
              >
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#F2F7FF]">
                    Send a Project Inquiry
                  </h2>
                  <p className="text-xs text-[#91A6C2] mt-1">
                    Share questions about HydroNex&apos;s public water-quality data, monitoring coverage, dashboard, or technical documentation.
                  </p>
                  <p id="inquiry-privacy-notice" className="mt-2 text-xs leading-relaxed text-[#91A6C2]">
                    Your name, email, optional organization, topic, and message are stored for the
                    configured retention period (90 days by default), then automatically deleted.
                    No email is sent. Do not include sensitive information.
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-lg bg-[#FF416C]/12 border border-[#FF416C]/45 text-xs text-[#FF416C]"
                  >
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="aq-name" className="block text-xs font-medium text-[#C7D6EA]">
                      Full Name
                    </label>
                    <input
                      id="aq-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Aarav Sharma"
                      className="w-full h-10 px-3.5 rounded-lg bg-[#091426] border border-[#203C58] text-sm text-[#F2F7FF] placeholder:text-[#91A6C2]/60 focus:outline-none focus:border-[#00E5FF] transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="aq-email" className="block text-xs font-medium text-[#C7D6EA]">
                      Work Email
                    </label>
                    <input
                      id="aq-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@utility.org"
                      className="w-full h-10 px-3.5 rounded-lg bg-[#091426] border border-[#203C58] text-sm text-[#F2F7FF] placeholder:text-[#91A6C2]/60 focus:outline-none focus:border-[#00E5FF] transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="aq-org" className="block text-xs font-medium text-[#C7D6EA]">
                      Organization / Utility (Optional)
                    </label>
                    <input
                      id="aq-org"
                      type="text"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="Municipal Water Board / Smart City Cell"
                      className="w-full h-10 px-3.5 rounded-lg bg-[#091426] border border-[#203C58] text-sm text-[#F2F7FF] placeholder:text-[#91A6C2]/60 focus:outline-none focus:border-[#00E5FF] transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="aq-topic" className="block text-xs font-medium text-[#C7D6EA]">
                      Topic
                    </label>
                    <select
                      id="aq-topic"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg bg-[#091426] border border-[#203C58] text-sm text-[#F2F7FF] focus:outline-none focus:border-[#00E5FF] transition-colors"
                    >
                      <option value="Dashboard question">Dashboard question</option>
                      <option value="Public data source question">Public data source question</option>
                      <option value="Coverage question">Coverage question</option>
                      <option value="Technical feedback">Technical feedback</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="aq-msg" className="block text-xs font-medium text-[#C7D6EA]">
                    Message
                  </label>
                  <textarea
                    id="aq-msg"
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share a question or feedback about the public monitoring dashboard..."
                    className="w-full p-3.5 rounded-lg bg-[#091426] border border-[#203C58] text-sm text-[#F2F7FF] placeholder:text-[#91A6C2]/60 focus:outline-none focus:border-[#00E5FF] transition-colors resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#367BFF] text-[#050816] font-display text-sm font-bold hover:brightness-110 transition-all cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{submitting ? 'Recording…' : 'Submit Inquiry'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
