import { AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useMySubscriptionQuery } from '@/hooks';
import Button from '@/components/ui/Button';

const graceMessage = (gracePeriodEnd: string | null) => {
  if (!gracePeriodEnd || new Date(gracePeriodEnd).getTime() <= Date.now()) {
    return 'O prazo para regularizar terminou. Seu plano será rebaixado para o gratuito na próxima verificação diária.';
  }

  const remainingDays = Math.max(1, Math.ceil((new Date(gracePeriodEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
  const formattedDate = new Intl.DateTimeFormat('pt-BR').format(new Date(gracePeriodEnd));
  return `Regularize até ${formattedDate} (${remainingDays} dia(s)) para não perder os benefícios do seu plano. Após essa data, sua conta volta ao plano gratuito.`;
};

export default function SubscriptionAlertBanner() {
  const { data: mine } = useMySubscriptionQuery();
  const navigate = useNavigate();

  if (mine?.subscription.status !== 'OVERDUE') return null;

  return (
    <div
      role="alert"
      className="mb-6 flex flex-col gap-4 rounded-2xl border border-red-300 bg-red-50 p-5 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
        <div>
          <h2 className="font-black">Pagamento em atraso</h2>
          <p className="mt-1 text-sm font-semibold text-red-800 dark:text-red-300">
            {graceMessage(mine.subscription.grace_period_end)}
          </p>
        </div>
      </div>
      <Button onClick={() => navigate('/plan')} className="shrink-0">
        Regularizar pagamento
      </Button>
    </div>
  );
}
