import { FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, CreditCard, QrCode, ShieldCheck, Users, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { Plan, PlanFeature } from '@/types';
import { formatCpf, isValidCpf, onlyDigits } from '@/utils/cpf';

interface CheckoutModalProps {
  plan: Plan;
  features: PlanFeature[];
  initialCycle: 'MONTHLY' | 'YEARLY';
  initialCpf: string;
  profileLoading: boolean;
  profileError: unknown;
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onSubmit: (details: { billing_cycle: 'MONTHLY' | 'YEARLY'; billing_type: 'CREDIT_CARD' | 'PIX'; cpfCnpj: string }) => void;
}

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Não foi possível concluir a operação.');
const optionClass = 'relative flex cursor-pointer flex-col gap-2 rounded-2xl border p-4 pr-10 transition-colors';
const optionIdle = 'border-slate-200 bg-white hover:border-slate-300 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-neutral-600';
const optionSelected = 'border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/30';

export default function CheckoutModal({
  plan,
  features,
  initialCycle,
  initialCpf,
  profileLoading,
  profileError,
  isPending,
  error,
  onClose,
  onSubmit,
}: CheckoutModalProps) {
  const [mounted, setMounted] = useState(false);
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>(initialCycle);
  const [paymentType, setPaymentType] = useState<'CREDIT_CARD' | 'PIX'>('CREDIT_CARD');
  const [cpf, setCpf] = useState(initialCpf);
  const [cpfError, setCpfError] = useState('');
  const isFree = plan.price_monthly === 0;
  const annualAvailable = plan.price_yearly !== null;
  const total = cycle === 'YEARLY' && annualAvailable ? plan.price_yearly! : plan.price_monthly;
  const paymentLabel = isFree ? 'Sem pagamento' : paymentType === 'PIX' ? 'Pix' : 'Cartão de crédito';
  const submitLabel = isPending
    ? 'Abrindo checkout...'
    : isFree
      ? 'Continuar com Free'
      : paymentType === 'PIX'
        ? 'Continuar com Pix'
        : 'Continuar para pagamento';
  const renewalNote = isFree
    ? 'Plano gratuito. Sem cobrança.'
    : cycle === 'YEARLY'
      ? `Pagamento de ${money(plan.price_yearly!)} referente a 12 meses. Equivale a ${money(plan.price_yearly! / 12)}/mês.`
      : 'Por mês, no ciclo mensal.';

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setCpf(initialCpf);
  }, [initialCpf]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCpfError('');
    if (!isValidCpf(cpf)) {
      setCpfError('Informe um CPF válido.');
      return;
    }
    onSubmit({
      billing_cycle: cycle,
      billing_type: isFree ? 'CREDIT_CARD' : paymentType,
      cpfCnpj: onlyDigits(cpf),
    });
  };

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto p-3 sm:p-5">
        <motion.button
          type="button"
          aria-label="Fechar modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 cursor-default bg-slate-950/60 backdrop-blur-sm"
        />
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-title"
          aria-describedby="checkout-description"
          initial={{ scale: 0.97, y: 10, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          exit={{ scale: 0.97, y: 10, opacity: 0 }}
          className="relative z-10 flex max-h-[90vh] w-full max-w-[850px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
        >
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 dark:border-neutral-800 sm:px-7">
            <div>
              <div className="mb-4 flex items-center gap-2 text-xs font-black text-slate-700 dark:text-neutral-200">
                <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-lg bg-teal-700 text-[11px] text-white">
                  Lf
                </span>
                <span>LF Studio</span>
              </div>
              <h2 id="checkout-title" className="text-xl font-black tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                Seu próximo passo começa aqui.
              </h2>
              <p id="checkout-description" className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
                Escolha como assinar. Confira tudo antes de continuar.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modal"
              className="shrink-0 rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <X aria-hidden="true" size={18} />
            </button>
          </header>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
              <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
                <div className="space-y-6">
                  <fieldset>
                    <legend className="mb-3 flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-teal-100 text-xs text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
                        1
                      </span>
                      Escolha o ciclo de cobrança
                    </legend>
                    <div className="grid grid-cols-2 gap-3">
                      <label className={`${optionClass} ${cycle === 'MONTHLY' ? optionSelected : optionIdle}`}>
                        <input
                          className="absolute right-3 top-3 h-4 w-4 accent-teal-700"
                          type="radio"
                          name="billingCycle"
                          value="MONTHLY"
                          checked={cycle === 'MONTHLY'}
                          onChange={() => setCycle('MONTHLY')}
                        />
                        <span className="text-sm font-black text-slate-900 dark:text-white">Mensal</span>
                        <span className="text-base font-black text-slate-900 dark:text-white">
                          {money(plan.price_monthly)}
                          <span className="text-xs font-semibold text-slate-500 dark:text-neutral-400"> /mês</span>
                        </span>
                        <span className="text-xs text-slate-500 dark:text-neutral-400">Cobrança a cada mês</span>
                      </label>
                      <label className={`${optionClass} ${!annualAvailable ? 'cursor-not-allowed opacity-55' : cycle === 'YEARLY' ? optionSelected : optionIdle}`}>
                        <input
                          className="absolute right-3 top-3 h-4 w-4 accent-teal-700"
                          type="radio"
                          name="billingCycle"
                          value="YEARLY"
                          checked={cycle === 'YEARLY'}
                          disabled={!annualAvailable}
                          onChange={() => setCycle('YEARLY')}
                        />
                        <span className="text-sm font-black text-slate-900 dark:text-white">Anual</span>
                        <span className="text-base font-black text-slate-900 dark:text-white">
                          {annualAvailable ? `${money(plan.price_yearly! / 12)} /mês` : '—'}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-neutral-400">
                          {annualAvailable ? `${money(plan.price_yearly!)} por ano` : 'Não disponível para este plano'}
                        </span>
                        {annualAvailable && (
                          <span className="w-fit rounded-full bg-green-100 px-2 py-1 text-[10px] font-black text-green-800 dark:bg-green-900/30 dark:text-green-300">
                            Economize {money(plan.price_monthly * 12 - plan.price_yearly!)}
                          </span>
                        )}
                      </label>
                    </div>
                  </fieldset>

                  {!isFree && (
                    <fieldset>
                      <legend className="mb-3 flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                        <span className="grid h-6 w-6 place-items-center rounded-full bg-teal-100 text-xs text-teal-800 dark:bg-teal-900/50 dark:text-teal-300">
                          2
                        </span>
                        Como prefere pagar?
                      </legend>
                      <div className="grid grid-cols-2 gap-3">
                        <label className={`${optionClass} ${paymentType === 'CREDIT_CARD' ? optionSelected : optionIdle}`}>
                          <input
                            className="absolute right-3 top-3 h-4 w-4 accent-teal-700"
                            type="radio"
                            name="paymentType"
                            value="CREDIT_CARD"
                            checked={paymentType === 'CREDIT_CARD'}
                            onChange={() => setPaymentType('CREDIT_CARD')}
                          />
                          <CreditCard aria-hidden="true" className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                          <span className="text-sm font-black text-slate-900 dark:text-white">Cartão</span>
                          <span className="text-xs text-slate-500 dark:text-neutral-400">Crédito</span>
                        </label>
                        <label className={`${optionClass} ${paymentType === 'PIX' ? optionSelected : optionIdle}`}>
                          <input
                            className="absolute right-3 top-3 h-4 w-4 accent-teal-700"
                            type="radio"
                            name="paymentType"
                            value="PIX"
                            checked={paymentType === 'PIX'}
                            onChange={() => setPaymentType('PIX')}
                          />
                          <QrCode aria-hidden="true" className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                          <span className="text-sm font-black text-slate-900 dark:text-white">Pix</span>
                          <span className="text-xs text-slate-500 dark:text-neutral-400">QR Code ou copia e cola</span>
                        </label>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-neutral-400">
                        {paymentType === 'CREDIT_CARD'
                          ? 'Você informará os dados do cartão na próxima etapa.'
                          : 'Na próxima etapa, você verá o QR Code e o código Pix para pagar.'}
                      </p>
                    </fieldset>
                  )}

                  <div>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <label htmlFor="checkout-cpf" className="text-sm font-black text-slate-900 dark:text-white">
                        CPF do titular
                      </label>
                      <span className="text-xs font-semibold text-slate-400 dark:text-neutral-500">Dados de cobrança</span>
                    </div>
                    <input
                      id="checkout-cpf"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                      type="text"
                      inputMode="numeric"
                      maxLength={14}
                      required
                      value={formatCpf(cpf)}
                      onChange={(event) => setCpf(formatCpf(event.target.value))}
                      placeholder="000.000.000-00"
                    />
                    <p className="mt-2 text-xs text-slate-500 dark:text-neutral-400">
                      Usado para identificar o responsável pela assinatura.
                    </p>
                    {profileLoading && (
                      <p className="mt-1 text-xs text-slate-400 dark:text-neutral-500">Carregando CPF do perfil...</p>
                    )}
                  </div>
                </div>

                <aside className="flex flex-col rounded-2xl border border-teal-100 bg-teal-50/70 p-5 dark:border-teal-900/50 dark:bg-teal-950/20">
                  <p className="text-[10px] font-black uppercase tracking-widest text-teal-800 dark:text-teal-300">
                    SEU NOVO PLANO
                  </p>
                  <div className="mt-4">
                    <h3 className="font-black text-slate-900 dark:text-white">Plano {plan.name}</h3>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-neutral-400">
                      <Users aria-hidden="true" size={14} />
                      {plan.max_patients === null ? 'Pacientes ilimitados' : `Até ${plan.max_patients} pacientes`}
                    </p>
                  </div>
                  <ul className="mt-5 hidden space-y-2 border-b border-teal-100 pb-5 dark:border-teal-900/50 lg:block">
                    {features
                      .filter((feature) => feature.enabled)
                      .map((feature) => (
                        <li key={feature.id} className="flex items-start gap-2 text-xs text-slate-700 dark:text-neutral-300">
                          <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                          <span>{feature.label}</span>
                        </li>
                      ))}
                  </ul>
                  <dl className="space-y-3 py-5 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500 dark:text-neutral-400">Ciclo de cobrança</dt>
                      <dd className="font-bold text-slate-800 dark:text-neutral-200">{cycle === 'YEARLY' ? 'Anual' : 'Mensal'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500 dark:text-neutral-400">Pagamento</dt>
                      <dd className="font-bold text-slate-800 dark:text-neutral-200">{paymentLabel}</dd>
                    </div>
                    {cycle === 'YEARLY' && (
                      <div className="flex justify-between gap-3 text-green-700 dark:text-green-400">
                        <dt>Economia no ano</dt>
                        <dd className="font-bold">{money(plan.price_monthly * 12 - plan.price_yearly!)}</dd>
                      </div>
                    )}
                  </dl>
                  <div aria-live="polite" className="border-t border-teal-100 pt-4 dark:border-teal-900/50">
                    <div className="flex items-end justify-between gap-3">
                      <span className="text-sm font-bold text-slate-800 dark:text-neutral-200">Total a pagar</span>
                      <span className="text-xl font-black text-slate-900 dark:text-white">{money(total)}</span>
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-neutral-400">{renewalNote}</p>
                  </div>
                  <p className="mt-auto flex items-start gap-2 border-t border-teal-100 pt-4 text-[11px] leading-relaxed text-slate-600 dark:border-teal-900/50 dark:text-neutral-300">
                    <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                    Você poderá revisar os dados antes de concluir o pagamento.
                  </p>
                </aside>
              </div>

              {(profileError || cpfError || error) && (
                <div className="mt-5 space-y-2" role="alert">
                  {profileError && (
                    <p className="rounded-lg bg-red-50 p-3 text-xs font-semibold text-red-700 dark:bg-red-950/30 dark:text-red-400">
                      Não foi possível carregar o CPF salvo: {errorText(profileError)}
                    </p>
                  )}
                  {cpfError && (
                    <p className="rounded-lg bg-red-50 p-3 text-xs font-semibold text-red-700 dark:bg-red-950/30 dark:text-red-400">
                      {cpfError}
                    </p>
                  )}
                  {error && (
                    <p className="rounded-lg bg-red-50 p-3 text-xs font-semibold text-red-700 dark:bg-red-950/30 dark:text-red-400">
                      {errorText(error)}
                    </p>
                  )}
                </div>
              )}
            </div>

            <footer className="shrink-0 border-t border-slate-100 px-5 py-4 dark:border-neutral-800 sm:px-7">
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  <ArrowLeft aria-hidden="true" size={16} />
                  Voltar aos planos
                </button>
                <Button type="submit" disabled={isPending || profileLoading} className="w-full sm:w-auto">
                  {submitLabel}
                </Button>
              </div>
              <p className="mt-3 text-center text-[10px] text-slate-400 dark:text-neutral-500">
                {isFree
                  ? 'Plano gratuito · nenhuma cobrança será realizada.'
                  : 'Seus dados de pagamento são processados com segurança pelo Asaas.'}
              </p>
            </footer>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body,
  );
}
