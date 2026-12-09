import { KeyboardEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Check, Clock3, Receipt, ShieldCheck, Sparkles, Users, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import CheckoutModal from '@/components/plan/CheckoutModal';
import { useAuth } from '@/contexts/AuthContext';
import {
  useAvailablePlansQuery,
  useCancelSubscriptionMutation,
  useMyPaymentsQuery,
  useMySubscriptionQuery,
  useStartCheckoutMutation,
} from '@/hooks';
import { KEYS } from '@/hooks/keys';
import { profileService } from '@/services/profileService';
import { SubscriptionPayment } from '@/services/subscriptionService';
import { useUIStore } from '@/store/uiStore';
import { Plan } from '@/types';
import { formatCpf } from '@/utils/cpf';
import { useSearchParams } from 'react-router-dom';

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const monthlyEquivalent = (yearlyPrice: number) => money(yearlyPrice / 12);
const date = (value: string) => new Intl.DateTimeFormat('pt-BR').format(new Date(value));
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Não foi possível concluir a operação.';

const statusLabels: Record<string, string> = {
  ACTIVE: 'ATIVO',
  OVERDUE: 'EM ATRASO',
  PENDING: 'PENDENTE',
  CANCELED: 'CANCELADO',
};
const statusClasses: Record<string, string> = {
  ACTIVE: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
  OVERDUE: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  PENDING: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  CANCELED: 'bg-slate-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-400',
};

function paymentStatus(payment: SubscriptionPayment) {
  return payment.status.replaceAll('_', ' ');
}

function graceMessage(gracePeriodEnd: string | null) {
  if (!gracePeriodEnd || new Date(gracePeriodEnd).getTime() <= Date.now()) {
    return 'O prazo para regularizar terminou. Seu plano será rebaixado para o gratuito na próxima verificação diária.';
  }
  const remainingDays = Math.max(1, Math.ceil((new Date(gracePeriodEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
  const formattedDate = new Intl.DateTimeFormat('pt-BR').format(new Date(gracePeriodEnd));
  return `Regularize até ${formattedDate} (${remainingDays} dia(s)) para não perder os benefícios do seu plano. Após essa data, sua conta volta ao plano gratuito.`;
}

export default function MyPlan() {
  const { user } = useAuth();
  const { data: mine, isLoading: subscriptionLoading, error: subscriptionError } = useMySubscriptionQuery();
  const { data: plans, isLoading: plansLoading, error: plansError } = useAvailablePlansQuery();
  const { data: payments, isLoading: paymentsLoading, error: paymentsError } = useMyPaymentsQuery(mine?.subscription.id);
  const { data: profile, isLoading: profileLoading, error: profileError } = useQuery({
    queryKey: [...KEYS.PROFILES, user?.id],
    queryFn: () => profileService.getById(user!.id),
    enabled: !!user,
  });
  const checkout = useStartCheckoutMutation();
  const cancelSubscription = useCancelSubscriptionMutation();
  const openDeleteModal = useUIStore((state) => state.openDeleteModal);
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'plan' | 'payments'>('plan');
  const [checkoutPlan, setCheckoutPlan] = useState<Plan | null>(null);
  const [checkoutInitialCycle, setCheckoutInitialCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [checkoutSuccessMessage, setCheckoutSuccessMessage] = useState('');

  const openCheckout = (plan: Plan, cycle: 'MONTHLY' | 'YEARLY' = 'MONTHLY') => {
    setCheckoutPlan(plan);
    setCheckoutInitialCycle(cycle === 'YEARLY' && plan.price_yearly !== null ? 'YEARLY' : 'MONTHLY');
  };

  const handleCheckout = async (details: { billing_cycle: 'MONTHLY' | 'YEARLY'; billing_type: 'CREDIT_CARD' | 'PIX'; cpfCnpj: string }) => {
    if (!checkoutPlan) return;

    try {
      const result = await checkout.mutateAsync({
        plan_id: checkoutPlan.id,
        billing_cycle: details.billing_cycle,
        billing_type: details.billing_type,
        cpfCnpj: details.cpfCnpj,
      });
      if (result.url) {
        window.location.href = result.url;
      } else {
        setCheckoutPlan(null);
        setCheckoutSuccessMessage('Plano atualizado! A alteração vale a partir da próxima cobrança.');
      }
    } catch {
      // The mutation error is rendered in the checkout modal.
    }
  };

  const confirmCancel = () => {
    const periodEnd = mine?.subscription.current_period_end;
    const hasFutureAccess = periodEnd && new Date(periodEnd) > new Date();
    const message = hasFutureAccess
      ? `Sua assinatura será cancelada e você mantém o acesso até ${date(periodEnd)}. Depois disso, seu plano volta ao gratuito.`
      : 'Sua assinatura será cancelada e seu acesso voltará ao plano gratuito.';
    openDeleteModal('Cancelar assinatura?', message, () => {
      cancelSubscription.mutate();
    });
  };

  const paymentMessage = searchParams.get('payment');
  const paymentBanner = paymentMessage === 'success'
    ? { text: 'Pagamento em processamento. Seu plano será atualizado assim que o Asaas confirmar.', style: 'bg-green-50 text-green-800 border-green-200 dark:bg-green-950/30 dark:text-green-300 dark:border-green-900' }
    : paymentMessage === 'cancel'
      ? { text: 'O pagamento foi cancelado. Você pode tentar novamente quando quiser.', style: 'bg-slate-50 text-slate-700 border-slate-200 dark:bg-neutral-900 dark:text-neutral-300 dark:border-neutral-800' }
      : paymentMessage === 'expired'
        ? { text: 'O prazo para concluir o pagamento expirou. Inicie uma nova tentativa para continuar.', style: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-900' }
        : null;

  const anyLoading = subscriptionLoading || plansLoading;
  // Cancelamento agendado: ainda no plano pago, com acesso até o fim do período já pago.
  const isCancelScheduled = !!mine?.subscription.canceled_at && mine.plan.code !== 'free';
  const currentPlanIsRecurring = !!mine && mine.plan.code !== 'free' && mine.plan.code !== 'internal' && mine.plan.price_monthly > 0;
  const annualPlan = plans?.find((plan) => plan.price_yearly !== null);
  const tabKeys = ['plan', 'payments'] as const;
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = tabKeys.indexOf(activeTab);
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabKeys.length;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabKeys.length) % tabKeys.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabKeys.length - 1;
    if (nextIndex !== null) {
      event.preventDefault();
      setActiveTab(tabKeys[nextIndex]);
      document.getElementById(`my-plan-tab-${tabKeys[nextIndex]}`)?.focus();
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-neutral-800 pb-6">
        <div>
          <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400 font-bold text-xs uppercase tracking-wider mb-1"><ShieldCheck size={16} /><span>ASSINATURA PROFISSIONAL</span></div>
          <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">Meu plano</h1>
          <p className="text-slate-500 dark:text-neutral-400 text-sm font-semibold mt-1">O plano certo para cada momento do seu estúdio.</p>
        </div>
        <p className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-neutral-400"><ShieldCheck size={16} className="text-teal-600 dark:text-teal-400" />Você no controle da sua assinatura</p>
      </div>

      {paymentBanner && <div role="status" className={`rounded-xl border p-4 text-sm font-semibold ${paymentBanner.style}`}>{paymentBanner.text}</div>}
      {checkoutSuccessMessage && <div role="status" className="rounded-xl border p-4 text-sm font-semibold bg-green-50 text-green-800 border-green-200 dark:bg-green-950/30 dark:text-green-300 dark:border-green-900">{checkoutSuccessMessage}</div>}
      {subscriptionError && <p role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/30 p-4 text-sm font-semibold text-red-700 dark:text-red-400">Erro ao carregar sua assinatura: {errorText(subscriptionError)}</p>}
      {plansError && <p role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/30 p-4 text-sm font-semibold text-red-700 dark:text-red-400">Erro ao carregar planos: {errorText(plansError)}</p>}
      {paymentsError && <p role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/30 p-4 text-sm font-semibold text-red-700 dark:text-red-400">Erro ao carregar faturas: {errorText(paymentsError)}</p>}
      {cancelSubscription.error && <p role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/30 p-4 text-sm font-semibold text-red-700 dark:text-red-400">Erro ao cancelar assinatura: {errorText(cancelSubscription.error)}</p>}

      <div role="tablist" aria-label="Informações da assinatura" className="flex gap-2 border-b border-slate-200 dark:border-neutral-800">
        <button id="my-plan-tab-plan" type="button" role="tab" aria-controls="my-plan-panel-plan" aria-selected={activeTab === 'plan'} tabIndex={activeTab === 'plan' ? 0 : -1} onClick={() => setActiveTab('plan')} onKeyDown={handleTabKeyDown} className={`border-b-2 px-4 py-3 text-sm font-bold transition-colors ${activeTab === 'plan' ? 'border-teal-600 text-teal-700 dark:text-teal-400' : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-white'}`}>Meu plano</button>
        <button id="my-plan-tab-payments" type="button" role="tab" aria-controls="my-plan-panel-payments" aria-selected={activeTab === 'payments'} tabIndex={activeTab === 'payments' ? 0 : -1} onClick={() => setActiveTab('payments')} onKeyDown={handleTabKeyDown} className={`border-b-2 px-4 py-3 text-sm font-bold transition-colors ${activeTab === 'payments' ? 'border-teal-600 text-teal-700 dark:text-teal-400' : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-white'}`}>Histórico de pagamentos</button>
      </div>

      <section id="my-plan-panel-plan" role="tabpanel" aria-labelledby="my-plan-tab-plan" hidden={activeTab !== 'plan'} className="space-y-8">
        {anyLoading ? <div className="py-12 text-center text-sm font-bold text-slate-400 animate-pulse">Carregando informações do plano...</div> : !subscriptionError ? (
          <>
            <section className="rounded-3xl border border-teal-100 dark:border-teal-900/40 bg-teal-50/60 dark:bg-teal-950/20 p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex items-start gap-4">
                  <div className="rounded-2xl bg-teal-100 dark:bg-teal-900/50 p-3 text-teal-700 dark:text-teal-300"><ShieldCheck size={24} /></div>
                  <div><p className="text-xs font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">SUA ASSINATURA ATUAL</p><h2 className="mt-1 text-2xl font-black text-slate-900 dark:text-white">{mine?.plan.name ?? 'Nenhuma assinatura ativa'}</h2>
                    {mine && <span className={`mt-2 inline-flex rounded-full px-3 py-1 text-[10px] font-black tracking-wide ${statusClasses[isCancelScheduled ? 'CANCELED' : mine.subscription.status] ?? statusClasses.CANCELED}`}>{isCancelScheduled ? 'CANCELADA' : statusLabels[mine.subscription.status] ?? mine.subscription.status}</span>}
                  </div>
                </div>
                {mine && <div className="text-left sm:text-right">
                  <p className="text-xs font-bold text-slate-500 dark:text-neutral-400">{mine.subscription.billing_cycle === 'YEARLY' ? 'Ciclo anual' : 'Ciclo mensal'}</p>
                  <p className="mt-1 text-2xl font-black text-slate-900 dark:text-white">{money(mine.subscription.billing_cycle === 'YEARLY' && mine.plan.price_yearly !== null ? mine.plan.price_yearly / 12 : mine.plan.price_monthly)}<span className="text-sm font-semibold text-slate-500">/mês</span></p>
                  {mine.subscription.billing_cycle === 'YEARLY' && mine.plan.price_yearly !== null && <p className="text-xs font-semibold text-slate-500 dark:text-neutral-400">Cobrança anual</p>}
                  {mine.subscription.current_period_end && <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-neutral-400 sm:justify-end"><CalendarDays size={14} /> Próxima renovação: {date(mine.subscription.current_period_end)}</p>}
                  {isCancelScheduled && mine.subscription.current_period_end && new Date(mine.subscription.current_period_end) > new Date() && <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-neutral-400">Você mantém o acesso até {date(mine.subscription.current_period_end)}.</p>}
                </div>}
              </div>
              {!mine && <p className="text-sm text-slate-500 dark:text-neutral-400">Escolha um plano abaixo para começar.</p>}
              {mine && mine.plan.code !== 'free' && mine.subscription.asaas_subscription_id && !mine.subscription.canceled_at && <div className="border-t border-teal-100 dark:border-teal-900/40 pt-4 flex justify-end"><Button variant="danger" onClick={confirmCancel} disabled={cancelSubscription.isPending}>{cancelSubscription.isPending ? 'Cancelando...' : 'Cancelar assinatura'}</Button></div>}
            </section>

            {mine?.subscription.status === 'OVERDUE' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-5">
                <div><h3 className="font-black text-red-800 dark:text-red-300">Pagamento em atraso</h3><p className="mt-1 text-xs font-semibold text-red-700 dark:text-red-400">{graceMessage(mine.subscription.grace_period_end)}</p></div>
                <Button onClick={() => openCheckout(mine.plan, mine.subscription.billing_cycle)}>Regularizar pagamento</Button>
              </div>
            )}

            <section className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3"><div><h2 className="text-xl font-black text-slate-900 dark:text-white">Encontre seu próximo plano</h2><p className="mt-1 text-sm font-semibold text-slate-500 dark:text-neutral-400">Mais possibilidades para cuidar e crescer.</p></div><p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-neutral-400"><Clock3 size={14} />Valores mensais</p></div>
              {plans?.length ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {plans.map((plan) => {
                    const isCurrent = plan.id === mine?.plan.id;
                    return (
                      <article key={plan.id} className={`relative flex flex-col gap-5 rounded-3xl border bg-white dark:bg-neutral-900 p-6 shadow-sm ${plan.is_featured ? 'border-teal-400 dark:border-teal-700 ring-2 ring-teal-100 dark:ring-teal-900/50' : 'border-slate-100 dark:border-neutral-800'}`}>
                        {plan.is_featured && <span className="absolute right-5 top-5 inline-flex items-center gap-1 rounded-full bg-teal-100 dark:bg-teal-900/50 px-2.5 py-1 text-[10px] font-black uppercase text-teal-800 dark:text-teal-300"><Sparkles size={12} />RECOMENDADO</span>}
                        <div className="pr-28"><h3 className="text-xl font-black text-slate-900 dark:text-white">{plan.name}</h3>{plan.description && <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">{plan.description}</p>}</div>
                        <div className="space-y-1"><p className="text-2xl font-black text-slate-900 dark:text-white">{money(plan.price_monthly)}<span className="text-sm font-semibold text-slate-400">/mês</span></p>{plan.price_monthly === 0 && <p className="text-xs font-semibold text-slate-500 dark:text-neutral-400">Gratuito</p>}{plan.price_yearly !== null && <p className="text-xs font-semibold text-slate-500 dark:text-neutral-400">Cobrança anual: {monthlyEquivalent(plan.price_yearly)}/mês</p>}</div>
                        <p className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-neutral-300"><Users size={16} className="text-teal-600 dark:text-teal-400" />{plan.max_patients === null ? 'Pacientes ilimitados' : `Até ${plan.max_patients} pacientes`}</p>
                        <div className="flex-1 border-t border-slate-100 dark:border-neutral-800 pt-4"><h4 className="mb-3 text-xs font-black text-slate-700 dark:text-neutral-200">O que está incluído</h4><ul className="space-y-2">{plan.plan_features.map((feature) => <li key={feature.id} className={`flex items-start gap-2 text-xs ${feature.enabled ? 'text-slate-700 dark:text-neutral-300' : 'text-slate-400 dark:text-neutral-500 line-through'}`}>{feature.enabled ? <Check className="h-4 w-4 shrink-0 text-teal-600" /> : <X className="h-4 w-4 shrink-0 text-slate-300" />}<span>{feature.label}</span></li>)}</ul></div>
                        <Button className="w-full" variant={isCurrent ? 'secondary' : 'primary'} disabled={isCurrent} onClick={() => openCheckout(plan)}>{isCurrent ? 'Plano atual' : mine ? 'Trocar para este plano' : 'Assinar'}</Button>
                      </article>
                    );
                  })}
                </div>
              ) : <p className="rounded-2xl border border-dashed border-slate-300 dark:border-neutral-700 p-8 text-center text-sm font-semibold text-slate-500">Nenhum plano disponível no momento.</p>}
            </section>

            <section className="space-y-4"><h2 className="text-xl font-black text-slate-900 dark:text-white">Antes de escolher</h2><div className="space-y-2">
              <details className="group rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4"><summary className="cursor-pointer text-sm font-bold text-slate-800 dark:text-neutral-200">Qual é a diferença entre os planos?</summary><p className="mt-3 text-sm text-slate-500 dark:text-neutral-400">Todos os planos incluem cadastro de pacientes, montagem de aulas e registro de evolução. O que muda é o limite de pacientes e a profundidade dos recursos: biblioteca completa, filtros, vídeos, relatórios, agenda e comunicação com o aluno entram a partir do plano PRO. No PREMIUM os pacientes são ilimitados e somam-se indicadores financeiros, gestão de sala/equipamentos, múltiplos profissionais e relatórios avançados.</p></details>
              <details className="group rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4"><summary className="cursor-pointer text-sm font-bold text-slate-800 dark:text-neutral-200">Como funciona a cobrança anual?</summary>{annualPlan && annualPlan.price_yearly !== null ? <p className="mt-3 text-sm text-slate-500 dark:text-neutral-400">No plano {annualPlan.name} você pode escolher a cobrança mensal de {money(annualPlan.price_monthly)} ou a anual de {money(annualPlan.price_yearly)}, equivalente a {monthlyEquivalent(annualPlan.price_yearly)} por mês. O valor total do ano aparece no momento do pagamento.</p> : <p className="mt-3 text-sm text-slate-500 dark:text-neutral-400">Nenhum plano está com cobrança anual disponível no momento.</p>}</details>
              <details className="group rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4"><summary className="cursor-pointer text-sm font-bold text-slate-800 dark:text-neutral-200">Onde acompanho meus pagamentos?</summary><p className="mt-3 text-sm text-slate-500 dark:text-neutral-400">Na aba “Histórico de pagamentos”, ao lado de “Meu plano”.</p></details>
            </div></section>
            <footer className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-slate-200 dark:border-neutral-800 pt-5 text-xs font-semibold text-slate-500 dark:text-neutral-400"><span>LF Studio · Cuidado com o seu estúdio em cada detalhe.</span><span>Assinatura gerenciada com segurança.</span></footer>
          </>
        ) : null}
      </section>

      <section id="my-plan-panel-payments" role="tabpanel" aria-labelledby="my-plan-tab-payments" hidden={activeTab !== 'payments'} className="space-y-6">
        {anyLoading ? <div className="py-12 text-center text-sm font-bold text-slate-400 animate-pulse">Carregando informações do plano...</div> : !subscriptionError ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <article className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5"><p className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500">ASSINATURA ATUAL</p>{mine ? <><div className="mt-2 flex items-center justify-between gap-3"><h2 className="text-lg font-black text-slate-900 dark:text-white">{mine.plan.name}</h2><span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${statusClasses[isCancelScheduled ? 'CANCELED' : mine.subscription.status] ?? statusClasses.CANCELED}`}>{isCancelScheduled ? 'CANCELADA' : statusLabels[mine.subscription.status] ?? mine.subscription.status}</span></div>{currentPlanIsRecurring ? <p className="mt-2 text-sm font-bold text-slate-700 dark:text-neutral-300">{money(mine.subscription.billing_cycle === 'YEARLY' && mine.plan.price_yearly !== null ? mine.plan.price_yearly / 12 : mine.plan.price_monthly)}/mês{mine.subscription.billing_cycle === 'YEARLY' && <span className="block text-xs font-semibold text-slate-500 dark:text-neutral-400">Cobrança anual</span>}</p> : <p className="mt-2 text-sm font-semibold text-slate-500 dark:text-neutral-400">Sem cobrança recorrente</p>}</> : <p className="mt-2 text-sm text-slate-500 dark:text-neutral-400">Nenhuma assinatura ativa</p>}</article>
              <article className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5"><p className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500">PRÓXIMA COBRANÇA</p>{currentPlanIsRecurring && mine?.subscription.current_period_end ? <><p className="mt-2 text-lg font-black text-slate-900 dark:text-white">{date(mine.subscription.current_period_end)}</p><p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">Próxima cobrança da sua assinatura.</p></> : <><p className="mt-2 text-lg font-black text-slate-900 dark:text-white">Sem cobrança prevista</p><p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">Seu plano atual não gera pagamentos recorrentes.</p></>}</article>
            </div>

            <section className="overflow-hidden rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-neutral-800 p-5"><div><h2 className="text-xl font-black text-slate-900 dark:text-white">Histórico de pagamentos</h2><p className="mt-1 text-xs font-semibold text-slate-500 dark:text-neutral-400">Acompanhe as cobranças da sua assinatura.</p></div><span className="self-start rounded-full bg-slate-100 dark:bg-neutral-800 px-3 py-1.5 text-[10px] font-black text-slate-600 dark:text-neutral-300">{payments?.length ? `${payments.length} ${payments.length === 1 ? 'registro' : 'registros'}` : 'Nenhum registro'}</span></div>
              {paymentsLoading ? <p className="p-8 text-center text-sm text-slate-400 animate-pulse">Carregando faturas...</p> : payments?.length ? <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="border-b border-slate-100 dark:border-neutral-800 text-slate-500 dark:text-neutral-400"><tr><th className="px-5 py-3 font-bold">Vencimento</th><th className="px-5 py-3 font-bold">Valor</th><th className="px-5 py-3 font-bold">Status</th><th className="px-5 py-3 font-bold">Fatura</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id} className="border-b last:border-0 border-slate-100 dark:border-neutral-800 text-slate-700 dark:text-neutral-300"><td className="px-5 py-4">{date(payment.due_date)}</td><td className="px-5 py-4 font-bold">{money(payment.value)}</td><td className="px-5 py-4">{paymentStatus(payment)}</td><td className="px-5 py-4">{payment.invoice_url ? <a className="font-bold text-teal-700 hover:underline dark:text-teal-400" href={payment.invoice_url} target="_blank" rel="noopener noreferrer">Ver fatura</a> : '—'}</td></tr>)}</tbody></table></div> : <div className="p-8 text-center"><Receipt className="mx-auto h-10 w-10 text-teal-600 dark:text-teal-400" /><h3 className="mt-3 text-lg font-black text-slate-900 dark:text-white">Tudo certo por aqui</h3><p className="mx-auto mt-2 max-w-lg text-sm text-slate-500 dark:text-neutral-400">Você está no plano {mine?.plan.name ?? 'atual'} e ainda não há pagamentos para exibir. Quando houver uma cobrança, ela aparecerá aqui.</p><Button className="mt-5" variant="secondary" onClick={() => setActiveTab('plan')}>Conhecer os planos</Button></div>}
            </section>
            <p className="flex items-start gap-2 rounded-2xl bg-teal-50/70 dark:bg-teal-950/20 p-4 text-xs font-semibold text-teal-800 dark:text-teal-300"><ShieldCheck size={16} className="shrink-0" />As informações de cobrança ficam sempre nesta aba, separadas dos recursos do seu plano.</p>
          </>
        ) : null}
      </section>

      {checkoutPlan && <CheckoutModal
        plan={checkoutPlan}
        features={plans?.find((plan) => plan.id === checkoutPlan.id)?.plan_features ?? []}
        initialCycle={checkoutInitialCycle}
        initialCpf={formatCpf(profile?.documento_cpf ?? '')}
        profileLoading={profileLoading}
        profileError={profileError}
        isPending={checkout.isPending}
        error={checkout.error}
        onClose={() => setCheckoutPlan(null)}
        onSubmit={handleCheckout}
      />}
    </div>
  );
}
