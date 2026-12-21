import { supabase } from '@/integrations/supabase/client';
import { BillingEnvironment, ChurnRiskAlert, FinancialAnomalyAlert, FinancialAnomalyKind } from '@/types';

export interface ProfessionalPlanInfo {
  name: string | null;
  code: string | null;
  max_patients: number | null;
  billing_cycle: 'MONTHLY' | 'YEARLY' | null;
  value: number;
  is_free: boolean;
}

export interface ProfessionalData {
  id: string;
  nome_completo: string;
  email?: string;
  telefone?: string | null;
  documento_cpf?: string | null;
  created_at: string;
  role: string;
  pacientes_count: number;
  status: 'ativo' | 'inativo';
  plan: ProfessionalPlanInfo | null;
}

export interface ProfessionalsOverviewKpis {
  professionals: number;
  patients: number;
  paidSubscriptions: number;
  mrr: number;
}

export interface ProfessionalsOverview {
  rows: ProfessionalData[];
  total: number;
  page: number;
  page_size: number;
  kpis: ProfessionalsOverviewKpis;
}

export type PlanFilter = 'todos' | 'free' | 'pagos';

interface OverviewRow {
  id: string;
  nome_completo: string | null;
  email: string | null;
  telefone: string | null;
  documento_cpf: string | null;
  role: string;
  created_at: string;
  plan_code: string | null;
  plan_name: string | null;
  price_monthly: number | null;
  max_patients: number | null;
  billing_cycle: 'MONTHLY' | 'YEARLY' | null;
  subscription_value: number | null;
  pacientes_count: number;
}

interface OverviewPayload {
  rows: OverviewRow[];
  total: number;
  page: number;
  page_size: number;
  kpis: {
    professionals: number;
    patients: number;
    paid_subscriptions: number;
    mrr: number;
  };
}

const toProfessional = (row: OverviewRow): ProfessionalData => ({
  id: row.id,
  nome_completo: row.nome_completo ?? '',
  email: row.email ?? undefined,
  telefone: row.telefone,
  documento_cpf: row.documento_cpf,
  created_at: row.created_at,
  role: row.role,
  pacientes_count: row.pacientes_count,
  status: 'ativo' as const,
  plan: row.plan_name
    ? {
        name: row.plan_name,
        code: row.plan_code,
        max_patients: row.max_patients,
        billing_cycle: row.billing_cycle,
        value: Number(row.subscription_value ?? 0),
        is_free: Number(row.price_monthly ?? 0) === 0,
      }
    : null,
});

export const adminService = {
  createPatientUser: async (data: {
    email: string;
    password?: string;
    nome_completo: string;
    documento_cpf: string;
    telefone: string;
    physio_id: string;
  }) => {
    const { data: response, error } = await supabase.functions.invoke('create-user', {
      body: {
        ...data,
        role: 'client'
      }
    });

    if (error) throw error;
    return response.user;
  },

  getProfessionalsOverview: async (params: {
    page?: number;
    pageSize?: number;
    search?: string;
    planFilter?: PlanFilter;
  } = {}): Promise<ProfessionalsOverview> => {
    const { data, error } = await supabase.rpc('admin_professionals_overview', {
      p_page: params.page ?? 1,
      p_page_size: params.pageSize ?? 30,
      p_search: params.search ?? '',
      p_plan_filter: params.planFilter ?? 'todos',
    });

    if (error) throw error;

    const payload = data as unknown as OverviewPayload;

    return {
      rows: (payload.rows ?? []).map(toProfessional),
      total: payload.total ?? 0,
      page: payload.page ?? 1,
      page_size: payload.page_size ?? 30,
      kpis: {
        professionals: payload.kpis?.professionals ?? 0,
        patients: payload.kpis?.patients ?? 0,
        paidSubscriptions: payload.kpis?.paid_subscriptions ?? 0,
        mrr: Number(payload.kpis?.mrr ?? 0),
      },
    };
  },

  getChurnRiskAlerts: async (): Promise<ChurnRiskAlert[]> => {
    const { data, error } = await supabase
      .from('ai_alerts')
      .select('id, subject_profile_id, severidade, titulo, descricao, payload, created_at, profiles:subject_profile_id (nome_completo, avatar_url)')
      .eq('tipo', 'churn_risco')
      .eq('scope', 'plataforma')
      .eq('lido', false)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[AdminService] Erro ao buscar alertas de churn:', error);
      return [];
    }

    const severityRank: Record<ChurnRiskAlert['severidade'], number> = {
      critica: 4,
      alta: 3,
      media: 2,
      baixa: 1,
    };

    return (data || []).map((row: any) => {
      const clinicaNome = row.profiles?.nome_completo || 'Clínica';
      const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
      const sugestaoIa = typeof payload.sugestao_ia === 'string' && payload.sugestao_ia.trim()
        ? payload.sugestao_ia
        : null;
      const acaoSugerida = sugestaoIa || (typeof payload.acao_sugerida === 'string' ? payload.acao_sugerida : '');

      return {
        id: row.id,
        profileId: row.subject_profile_id,
        clinicaNome,
        avatar: row.profiles?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(clinicaNome)}`,
        plano: typeof payload.plano_nome === 'string' ? payload.plano_nome : 'Sem plano',
        severidade: row.severidade,
        score: typeof payload.score === 'number' ? payload.score : 0,
        descricao: typeof row.descricao === 'string' ? row.descricao : '',
        acaoSugerida,
        createdAt: row.created_at,
      } satisfies ChurnRiskAlert;
    }).sort((a, b) => severityRank[b.severidade] - severityRank[a.severidade] || b.score - a.score);
  },

  dismissChurnRiskAlert: async (id: string): Promise<void> => {
    const { error } = await supabase.from('ai_alerts').update({ lido: true }).eq('id', id);
    if (error) throw error;
  },

  getFinancialAnomalyAlerts: async (): Promise<FinancialAnomalyAlert[]> => {
    const { data, error } = await supabase
      .from('ai_alerts')
      .select('id, subject_profile_id, severidade, titulo, descricao, payload, created_at, profiles:subject_profile_id (nome_completo, avatar_url)')
      .eq('tipo', 'anomalia_financeira')
      .eq('scope', 'plataforma')
      .eq('lido', false)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[AdminService] Erro ao buscar anomalias financeiras:', error);
      return [];
    }

    const typeLabels: Record<FinancialAnomalyKind, string> = {
      falhas_cobranca: 'Falhas de cobrança',
      estorno: 'Estorno',
      chargeback: 'Chargeback',
      cancelamento_rapido: 'Cancelamento rápido',
    };
    const severityRank: Record<FinancialAnomalyAlert['severidade'], number> = {
      critica: 4,
      alta: 3,
      media: 2,
      baixa: 1,
    };

    return (data || []).map((row: any) => {
      const clinicaNome = row.profiles?.nome_completo || 'Clínica';
      const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
      const tipo = payload.tipo_anomalia as FinancialAnomalyKind;
      return {
        id: row.id,
        profileId: row.subject_profile_id ?? null,
        clinicaNome,
        avatar: row.profiles?.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(clinicaNome)}`,
        plano: typeof payload.plano_nome === 'string' ? payload.plano_nome : 'Sem plano',
        tipo,
        tipoLabel: typeLabels[tipo] ?? 'Anomalia',
        severidade: row.severidade,
        titulo: typeof row.titulo === 'string' ? row.titulo : '',
        descricao: typeof row.descricao === 'string' ? row.descricao : '',
        valor: typeof payload.valor === 'number' ? payload.valor : null,
        createdAt: row.created_at,
      } satisfies FinancialAnomalyAlert;
    }).sort((a, b) => severityRank[b.severidade] - severityRank[a.severidade]
      || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  dismissFinancialAnomalyAlert: async (id: string): Promise<void> => {
    const { error } = await supabase.from('ai_alerts').update({ lido: true }).eq('id', id);
    if (error) throw error;
  },

  getBillingEnvironment: async (): Promise<BillingEnvironment> => {
    const { data, error } = await supabase.functions.invoke('asaas-environment', { body: {} });
    if (error) {
      console.error('[AdminService] Erro ao consultar o ambiente de cobrança:', error);
      throw error;
    }
    return data as BillingEnvironment;
  },
};
