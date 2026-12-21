import { ShieldCheck, TriangleAlert } from 'lucide-react';
import { BillingEnvironment } from '@/types';

const environmentStyles: Record<BillingEnvironment['ambiente'], { label: string; badge: string }> = {
  producao: {
    label: 'PRODUÇÃO',
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200/40',
  },
  sandbox: {
    label: 'SANDBOX',
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400 border border-amber-200/40',
  },
  nao_configurado: {
    label: 'NÃO CONFIGURADO',
    badge: 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-400 border border-red-200/40',
  },
};

export default function BillingEnvironmentCard({ environment }: { environment: BillingEnvironment }) {
  const style = environmentStyles[environment.ambiente];

  return (
    <article className="p-4 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ambiente de cobrança</h3>
        <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-full ${style.badge}`}>
          {style.label}
        </span>
      </div>

      <div className="mt-4 space-y-2 text-[11px] text-slate-600 dark:text-neutral-300">
        <p className="break-all">
          <span className="font-semibold text-slate-500 dark:text-neutral-400">URL base: </span>
          {environment.url_base ?? 'Não configurada'}
        </p>
        <p className="flex items-center gap-2">
          {environment.chave_configurada
            ? <ShieldCheck size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
            : <TriangleAlert size={14} className="shrink-0 text-red-600 dark:text-red-400" />}
          <span>Chave da API: {environment.chave_configurada ? 'Configurada' : 'Não configurada'}</span>
        </p>
        <p className="flex items-center gap-2">
          {environment.token_webhook_configurado
            ? <ShieldCheck size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
            : <TriangleAlert size={14} className="shrink-0 text-red-600 dark:text-red-400" />}
          <span>Token do webhook: {environment.token_webhook_configurado ? 'Configurado' : 'Não configurado'}</span>
        </p>
      </div>
    </article>
  );
}
