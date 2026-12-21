import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminService, PlanFilter, ProfessionalData } from '@/services/adminService';
import KPICard from '@/components/dashboard/KPICard';
import { Users, ShieldCheck, Search, Activity, ChevronLeft, ChevronRight, Wallet, BadgeDollarSign, Radar, ShieldAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { formatCpf } from '@/utils/cpf';
import ChurnRiskCard from '@/components/admin/ChurnRiskCard';
import FinancialAnomalyCard from '@/components/admin/FinancialAnomalyCard';
import BillingEnvironmentCard from '@/components/admin/BillingEnvironmentCard';
import {
  useBillingEnvironmentQuery,
  useChurnRiskAlertsQuery,
  useDismissChurnRiskAlertMutation,
  useFinancialAnomalyAlertsQuery,
  useDismissFinancialAnomalyAlertMutation,
} from '@/hooks/queries/useAdmin';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export default function AdminProfessionals() {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<PlanFilter>('todos');
  const [page, setPage] = useState(1);
  const pageSize = 30;

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timeout);
  }, [searchTerm]);

  const { data: overview, isLoading } = useQuery({
    queryKey: ['admin', 'professionals', page, pageSize, debouncedSearch, planFilter],
    queryFn: () => adminService.getProfessionalsOverview({
      page,
      pageSize,
      search: debouncedSearch,
      planFilter,
    }),
  });

  const professionals = overview?.rows ?? [];
  const kpis = overview?.kpis ?? { professionals: 0, patients: 0, paidSubscriptions: 0, mrr: 0 };
  const totalPages = Math.max(1, Math.ceil((overview?.total ?? 0) / pageSize));
  const { data: churnRiskAlerts = [], isLoading: isLoadingChurnRiskAlerts } = useChurnRiskAlertsQuery();
  const dismissChurnRiskAlert = useDismissChurnRiskAlertMutation();
  const { data: financialAnomalyAlerts = [], isLoading: isLoadingFinancialAnomalyAlerts } = useFinancialAnomalyAlertsQuery();
  const dismissFinancialAnomalyAlert = useDismissFinancialAnomalyAlertMutation();
  const { data: billingEnvironment, isLoading: isLoadingBillingEnvironment } = useBillingEnvironmentQuery();

  const formatPlanValue = (plan: NonNullable<ProfessionalData['plan']>) => {
    if (plan.is_free) return 'Gratuito';
    const monthlyValue = plan.billing_cycle === 'YEARLY' ? plan.value / 12 : plan.value;
    return plan.billing_cycle === 'YEARLY'
      ? `${money.format(monthlyValue)}/mês · anual`
      : `${money.format(monthlyValue)}/mês`;
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-neutral-800 pb-6">
        <div>
          <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400 font-bold text-xs uppercase tracking-wider mb-1">
            <ShieldCheck size={16} />
            <span>Painel Super Admin</span>
          </div>
          <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">Gestão de Profissionais</h1>
          <p className="text-slate-500 dark:text-neutral-400 text-xs font-semibold mt-1">
            Visão geral da plataforma e controle de acesso profissional.
          </p>
        </div>
        <span className="bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400 text-xs font-bold px-4 py-2 rounded-2xl border border-teal-100 dark:border-neutral-800/50">
          {kpis.professionals} Cadastrados
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        <KPICard
          title="Total Profissionais"
          value={kpis.professionals}
          subValue="Ativos"
          icon={ShieldCheck}
          variant="teal"
        />
        <KPICard
          title="Alunos Totais"
          value={kpis.patients}
          subValue="Base Global"
          icon={Users}
          variant="amber"
        />
        <KPICard
          title="Média Alunos/Prof"
          value={(kpis.patients / Math.max(1, kpis.professionals)).toFixed(1)}
          subValue="Produtividade"
          icon={Activity}
          variant="red"
        />
        <KPICard
          title="Assinaturas ativas"
          value={kpis.paidSubscriptions}
          subValue="Pagas"
          icon={BadgeDollarSign}
          variant="teal"
        />
        <KPICard
          title="Receita recorrente"
          value={money.format(kpis.mrr)}
          subValue="Por mês"
          icon={Wallet}
          variant="amber"
        />
        <KPICard
          title="Receita anual projetada"
          value={money.format(kpis.mrr * 12)}
          subValue="12 meses"
          icon={BadgeDollarSign}
          variant="red"
        />
      </div>

      {isLoadingBillingEnvironment ? (
        <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-slate-100 dark:border-neutral-800 shadow-sm p-6">
          <div className="text-center py-4 text-slate-400 text-xs font-bold animate-pulse">Carregando...</div>
        </section>
      ) : billingEnvironment ? (
        <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-slate-100 dark:border-neutral-800 shadow-sm p-6">
          <BillingEnvironmentCard environment={billingEnvironment} />
        </section>
      ) : null}

      <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-slate-100 dark:border-neutral-800 shadow-sm p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Radar size={18} className="text-teal-600 dark:text-teal-400" />
            <h2 className="text-sm font-black text-slate-900 dark:text-white">Clientes em Risco de Churn</h2>
          </div>
          <span className="bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400 text-xs font-bold px-3 py-1.5 rounded-2xl border border-teal-100 dark:border-neutral-800/50">
            {churnRiskAlerts.length} alertas
          </span>
        </div>

        {isLoadingChurnRiskAlerts ? (
          <div className="text-center py-8 text-slate-400 text-xs font-bold animate-pulse">Carregando alertas...</div>
        ) : churnRiskAlerts.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {churnRiskAlerts.map((alert) => (
              <ChurnRiskCard
                key={alert.id}
                alert={alert}
                onDismiss={(id) => dismissChurnRiskAlert.mutate(id)}
              />
            ))}
          </div>
        ) : (
          <p className="text-center py-8 text-xs font-semibold text-slate-400 dark:text-neutral-500">
            Nenhuma clínica em risco de churn no momento.
          </p>
        )}
      </section>

      <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-slate-100 dark:border-neutral-800 shadow-sm p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert size={18} className="text-teal-600 dark:text-teal-400" />
            <h2 className="text-sm font-black text-slate-900 dark:text-white">Anomalias Financeiras</h2>
          </div>
          <span className="bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-400 text-xs font-bold px-3 py-1.5 rounded-2xl border border-teal-100 dark:border-neutral-800/50">
            {financialAnomalyAlerts.length} alertas
          </span>
        </div>

        {isLoadingFinancialAnomalyAlerts ? (
          <div className="text-center py-8 text-slate-400 text-xs font-bold animate-pulse">Carregando anomalias...</div>
        ) : financialAnomalyAlerts.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {financialAnomalyAlerts.map((alert) => (
              <FinancialAnomalyCard
                key={alert.id}
                alert={alert}
                onDismiss={(id) => dismissFinancialAnomalyAlert.mutate(id)}
              />
            ))}
          </div>
        ) : (
          <p className="text-center py-8 text-xs font-semibold text-slate-400 dark:text-neutral-500">
            Nenhuma anomalia financeira detectada no momento.
          </p>
        )}
      </section>

      <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-slate-100 dark:border-neutral-800 shadow-sm p-6 space-y-6">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative w-full sm:flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(event) => {
                setSearchTerm(event.target.value);
                setPage(1);
              }}
              placeholder="Buscar por nome, e-mail ou telefone..."
              className="w-full bg-slate-50 dark:bg-neutral-850 border-none rounded-2xl pl-10 pr-4 py-3 text-xs font-medium outline-none text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex rounded-2xl bg-slate-100 dark:bg-neutral-800 p-1" role="group" aria-label="Filtrar por plano">
            {([
              ['todos', 'Todos'],
              ['free', 'Free'],
              ['pagos', 'Pagos'],
            ] as const).map(([value, label]) => {
              const selected = planFilter === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setPlanFilter(value);
                    setPage(1);
                  }}
                  className={`relative flex-1 min-w-[68px] px-4 py-2 rounded-xl text-xs font-black transition-colors ${selected ? 'text-teal-800 dark:text-teal-300' : 'text-slate-500 dark:text-neutral-400 hover:text-slate-700 dark:hover:text-neutral-200'}`}
                >
                  {selected && (
                    <motion.span
                      layoutId="admin-professionals-filter-pill"
                      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                      className="absolute inset-0 rounded-xl bg-white dark:bg-neutral-700 shadow-sm"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {isLoading ? (
          <div className="text-center py-12 text-slate-400 text-xs font-bold animate-pulse">Carregando...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-50 dark:border-neutral-800 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  <th className="pb-3 px-4">Profissional</th>
                  <th className="pb-3 px-4">CPF</th>
                  <th className="pb-3 px-4">Telefone</th>
                  <th className="pb-3 px-4">Plano</th>
                  <th className="pb-3 px-4">Alunos</th>
                  <th className="pb-3 px-4">Entrada</th>
                  <th className="pb-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 dark:divide-neutral-800 text-xs">
                {professionals.map((professional) => (
                  <tr key={professional.id} className="hover:bg-slate-50/50 dark:hover:bg-neutral-800/30 transition-colors">
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-teal-100 dark:bg-teal-900/40 flex items-center justify-center text-teal-700 dark:text-teal-400 font-black">
                          {professional.nome_completo?.charAt(0).toUpperCase() || 'U'}
                        </div>
                        <div>
                          <div className="text-xs font-black text-neutral-900 dark:text-white">{professional.nome_completo || 'Sem Nome'}</div>
                          <div className="text-[10px] font-bold text-neutral-400 mt-0.5">{professional.email || 'Sem e-mail'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      <div className="text-xs font-black text-neutral-900 dark:text-white">{professional.documento_cpf ? formatCpf(professional.documento_cpf) : 'Sem CPF'}</div>
                    </td>
                    <td className="py-4 px-4">
                      <div className="text-xs font-black text-neutral-900 dark:text-white">{professional.telefone || 'Sem telefone'}</div>
                      <div className="text-[10px] font-bold text-neutral-400 mt-0.5">{professional.role === 'super_admin' ? 'Super Admin' : 'Admin'}</div>
                    </td>
                    <td className="py-4 px-4">
                      <div className="text-xs font-black text-neutral-900 dark:text-white">{professional.plan?.name || 'Sem plano'}</div>
                      <div className="text-[10px] font-bold text-neutral-400 mt-0.5">{professional.plan ? formatPlanValue(professional.plan) : '-'}</div>
                    </td>
                    <td className="py-4 px-4">
                      <div className="text-xs font-black text-neutral-900 dark:text-white">{professional.pacientes_count}</div>
                      <div className="text-[10px] font-bold text-neutral-400 mt-0.5">
                        {professional.plan ? professional.plan.max_patients === null ? 'ilimitado' : `de ${professional.plan.max_patients} permitidos` : '-'}
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      <div className="text-xs font-black text-neutral-900 dark:text-white">{new Date(professional.created_at).toLocaleDateString('pt-BR')}</div>
                    </td>
                    <td className="py-4 px-4 text-right"><span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400">Ativo</span></td>
                  </tr>
                ))}
                {professionals.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs font-bold text-slate-400">Nenhum profissional encontrado.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex justify-center items-center gap-3 pt-6 border-t border-slate-50 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => setPage(current => Math.max(1, current - 1))}
            disabled={page === 1 || totalPages === 1}
            className="p-2 border border-slate-200 dark:border-neutral-700 rounded-xl disabled:opacity-30 cursor-pointer shadow-xs transition-colors hover:bg-slate-50 dark:hover:bg-neutral-800 text-slate-600 dark:text-neutral-400"
          >
            <ChevronLeft size={18} />
          </button>
          <span className="text-xs font-black text-neutral-400">Página {page} de {totalPages}</span>
          <button
            type="button"
            onClick={() => setPage(current => Math.min(totalPages, current + 1))}
            disabled={page >= totalPages || totalPages === 1}
            className="p-2 border border-slate-200 dark:border-neutral-700 rounded-xl disabled:opacity-30 cursor-pointer shadow-xs transition-colors hover:bg-slate-50 dark:hover:bg-neutral-800 text-slate-600 dark:text-neutral-400"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
