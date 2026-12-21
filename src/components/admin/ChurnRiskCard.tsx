import { X } from 'lucide-react';
import { ChurnRiskAlert } from '@/types';

const severityStyles: Record<ChurnRiskAlert['severidade'], { label: string; card: string; badge: string }> = {
  critica: {
    label: 'CRÍTICO',
    card: 'border-red-200 dark:border-red-950/40 bg-red-50/10 dark:bg-red-950/5',
    badge: 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-400 border border-red-200/40',
  },
  alta: {
    label: 'ALTO',
    card: 'border-orange-200 dark:border-orange-950/40 bg-orange-50/10 dark:bg-orange-950/5',
    badge: 'bg-orange-50 text-orange-700 dark:bg-orange-950/30 dark:text-orange-400 border border-orange-200/40',
  },
  media: {
    label: 'MÉDIO',
    card: 'border-amber-200 dark:border-amber-950/40 bg-amber-50/10 dark:bg-amber-950/5',
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400 border border-amber-200/40',
  },
  baixa: {
    label: 'BAIXO',
    card: 'border-emerald-200 dark:border-emerald-950/40 bg-emerald-50/10 dark:bg-emerald-950/5',
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200/40',
  },
};

export default function ChurnRiskCard({
  alert,
  onDismiss,
}: {
  alert: ChurnRiskAlert;
  onDismiss: (id: string) => void;
}) {
  const style = severityStyles[alert.severidade];

  return (
    <article className={`p-4 rounded-xl border transition-colors ${style.card}`}>
      <div className="flex justify-between items-start gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={alert.avatar}
            alt={alert.clinicaNome}
            className="w-10 h-10 rounded-full object-cover shrink-0 border border-neutral-100 dark:border-neutral-700"
          />
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">{alert.clinicaNome}</h3>
            <p className="text-[10px] font-semibold text-slate-500 dark:text-neutral-400 mt-1 truncate">{alert.plano}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`text-[8px] font-black uppercase tracking-wider px-2 py-1 rounded-full ${style.badge}`}>
            {style.label}
          </span>
          <button
            type="button"
            aria-label="Dispensar alerta"
            className="p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-white/70 dark:hover:bg-neutral-800 transition-colors"
            onClick={(event) => {
              event.stopPropagation();
              onDismiss(alert.id);
            }}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">Pontuação de risco</span>
        <span className="text-sm font-black text-slate-900 dark:text-white">{alert.score}<span className="text-[10px] text-slate-400 dark:text-neutral-500">/100</span></span>
      </div>
      <div className="h-1.5 mt-1.5 rounded-full bg-slate-100 dark:bg-neutral-800 overflow-hidden">
        <div className="h-full rounded-full bg-current text-orange-500 dark:text-orange-400" style={{ width: `${Math.min(100, Math.max(0, alert.score))}%` }} />
      </div>

      <p className="text-[11px] text-slate-600 dark:text-neutral-300 leading-relaxed mt-3">
        {alert.descricao}
      </p>
      <div className="mt-3 rounded-lg bg-white/70 dark:bg-neutral-900/60 border border-slate-100 dark:border-neutral-800 p-3">
        <p className="text-[9px] font-black uppercase tracking-wider text-teal-700 dark:text-teal-400 mb-1">Abordagem sugerida</p>
        <p className="text-xs font-semibold text-slate-800 dark:text-neutral-200 leading-relaxed">{alert.acaoSugerida}</p>
      </div>
    </article>
  );
}
