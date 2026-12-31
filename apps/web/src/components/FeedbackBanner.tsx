import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type FeedbackTone = 'success' | 'error' | 'warning' | 'info';

interface FeedbackBannerProps {
  tone: FeedbackTone;
  message: string;
  onDismiss?: () => void;
  className?: string;
}

const TONE_STYLES: Record<FeedbackTone, string> = {
  success: 'bg-[#163B28] text-white border-[#163B28]/40',
  error: 'bg-rose-700 text-white border-rose-800/50',
  warning: 'bg-amber-950 text-amber-100 border-amber-500/40',
  info: 'bg-[#2a1d15] text-[#f5efe6] border-[#d9a66c]/30',
};

export function FeedbackBanner({
  tone,
  message,
  onDismiss,
  className = '',
}: FeedbackBannerProps) {
  const isUrgent = tone === 'error' || tone === 'warning';
  const Icon =
    tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle;

  return (
    <div
      role={isUrgent ? 'alert' : 'status'}
      aria-live={isUrgent ? 'assertive' : 'polite'}
      className={`rounded-2xl border px-4 py-3 text-sm font-semibold flex items-center justify-between gap-3 shadow-md ${TONE_STYLES[tone]} ${className}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="leading-snug">{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup pemberitahuan"
          className="p-1 rounded-full hover:bg-white/15 transition shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
