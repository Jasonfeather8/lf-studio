import { X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AbandonmentAlert } from '../../types';
import { useUIStore } from '../../store/uiStore';

const severityStyles: Record<AbandonmentAlert['severidade'], { label: string; card: string; badge: string }> = {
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

export default function AbandonmentAlertCard({
  alert,
  onDismiss,
}: {
  alert: AbandonmentAlert;
  onDismiss: (id: string) => void;
}) {
  const { setActivePatientId } = useUIStore();
  const navigate = useNavigate();
  const style = severityStyles[alert.severidade];

  const handleAlertClick = () => {
    setActivePatientId(alert.patientId);
    navigate('/patients');
  };

  return (
    <div
      onClick={handleAlertClick}
      className={`p-3.5 rounded-xl border transition-all ${style.card} cursor-pointer hover:bg-surface-container-low dark:hover:bg-neutral-850 hover:shadow-md active:scale-[0.98] group`}
    >
      <div className="flex justify-between items-start gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <img src={alert.avatar} alt={alert.patientName} className="w-9 h-9 rounded-full object-cover shrink-0 border border-neutral-100 dark:border-neutral-700" />
          <h6 className="text-xs font-bold text-on-surface dark:text-white leading-tight truncate group-hover:text-[#0a5c4e] transition-colors">
            {alert.patientName}
          </h6>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${style.badge}`}>
            {style.label} • {alert.score}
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
      <p className="text-[10.5px] text-on-surface-variant dark:text-neutral-300 leading-relaxed italic border-l-2 border-outline-variant/50 pl-2 mt-2">
        &ldquo;{alert.descricao}&rdquo;
      </p>
      <p className="mt-3 text-xs font-semibold text-amber-800 dark:text-amber-300">
        {alert.acaoSugerida}
      </p>
    </div>
  );
}
