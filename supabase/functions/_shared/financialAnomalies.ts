import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { sendEmail } from './email.ts';

export const FINANCIAL_ANOMALY_LABELS = {
  falhas_cobranca: 'Falhas de cobrança',
  estorno: 'Estorno',
  chargeback: 'Chargeback',
  cancelamento_rapido: 'Cancelamento rápido',
} as const;

export function financialAnomalyLabel(tipo: string): string {
  return FINANCIAL_ANOMALY_LABELS[tipo as keyof typeof FINANCIAL_ANOMALY_LABELS] ?? tipo;
}

interface FinancialAnomaly {
  alert_id: string;
  profile_id: string;
  nome: string;
  email: string | null;
  tipo_anomalia: keyof typeof FINANCIAL_ANOMALY_LABELS;
  plano: string | null;
  severidade: string;
  titulo: string;
  descricao: string;
  valor: number | null;
  novo: boolean;
}

export interface FinancialAnomalyScanSummary {
  janela_dias: number;
  anomalias: number;
  novos: number;
  emails_enviados: number;
  emails_falhos: number;
  erros: Array<Record<string, string>>;
}

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const escapeHtml = (value: string) => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

export async function runFinancialAnomalyScan(
  db: SupabaseClient,
  janelaDias = 60,
): Promise<FinancialAnomalyScanSummary> {
  const summary: FinancialAnomalyScanSummary = {
    janela_dias: janelaDias,
    anomalias: 0,
    novos: 0,
    emails_enviados: 0,
    emails_falhos: 0,
    erros: [],
  };

  let result: Record<string, unknown>;
  try {
    const { data, error } = await db.rpc('ai_scan_financial_anomalies', { p_janela_dias: janelaDias });
    if (error) {
      console.error('[financial-anomalies] Financial anomaly RPC failed', { message: error.message });
      summary.erros.push({ tipo: 'rpc', erro: error.message });
      return summary;
    }
    result = data && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : {};
  } catch (error) {
    console.error('[financial-anomalies] Financial anomaly RPC failed', { message: errorMessage(error) });
    summary.erros.push({ tipo: 'rpc', erro: errorMessage(error) });
    return summary;
  }

  summary.janela_dias = typeof result.janela_dias === 'number' ? result.janela_dias : janelaDias;
  summary.anomalias = typeof result.anomalias === 'number' ? result.anomalias : 0;
  const anomalies = Array.isArray(result.lista) ? result.lista as FinancialAnomaly[] : [];
  const newAnomalies = anomalies.filter((anomaly) => anomaly?.novo === true);
  summary.novos = typeof result.novos === 'number' ? result.novos : newAnomalies.length;

  if (newAnomalies.length === 0) return summary;

  const { data: superAdmins, error: recipientsError } = await db
    .from('profiles')
    .select('id, nome_completo, email')
    .eq('role', 'super_admin')
    .not('email', 'is', null);

  if (recipientsError) {
    console.error('[financial-anomalies] Failed to load super administrator recipients', {
      message: recipientsError.message,
    });
    summary.erros.push({ tipo: 'destinatarios', erro: recipientsError.message });
    return summary;
  }

  const alertItems = newAnomalies.map((anomaly) => {
    const value = typeof anomaly.valor === 'number'
      ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(anomaly.valor)
      : null;
    return `<li style="margin: 0 0 16px; padding: 0 0 14px; border-bottom: 1px solid #e5e7eb;">
      <div style="font-size: 16px; font-weight: 700; color: #111827;">${escapeHtml(anomaly.nome ?? 'Clínica')}</div>
      <div style="margin: 6px 0; color: #b45309; font-weight: 700;">${escapeHtml(financialAnomalyLabel(anomaly.tipo_anomalia))} · Severidade: ${escapeHtml(anomaly.severidade)}</div>
      <div style="font-weight: 700; color: #111827;">${escapeHtml(anomaly.titulo)}</div>
      <div style="margin-top: 6px; color: #374151; line-height: 1.5;">${escapeHtml(anomaly.descricao)}</div>
      ${value === null ? '' : `<div style="margin-top: 6px; color: #374151;">Valor: ${escapeHtml(value)}</div>`}
    </li>`;
  }).join('');
  const html = `<div style="font-family: Arial, sans-serif; color: #1f2937; max-width: 640px; margin: 0 auto; line-height: 1.5;">
    <h1 style="font-size: 22px;">Anomalias financeiras detectadas</h1>
    <ul style="padding-left: 20px;">${alertItems}</ul>
  </div>`;
  const count = newAnomalies.length;
  const subject = `Anomalias financeiras: ${count} ${count === 1 ? 'anomalia' : 'anomalias'} detectada${count === 1 ? '' : 's'}`;

  for (const admin of superAdmins ?? []) {
    const email = typeof admin.email === 'string' ? admin.email.trim() : '';
    if (!email) continue;
    try {
      const emailResult = await sendEmail({ to: email, subject, html });
      if (emailResult.ok) {
        summary.emails_enviados += 1;
      } else {
        summary.emails_falhos += 1;
        summary.erros.push({ tipo: 'email', profile_id: admin.id, erro: emailResult.error });
      }
    } catch (error) {
      summary.emails_falhos += 1;
      summary.erros.push({ tipo: 'email', profile_id: admin.id, erro: errorMessage(error) });
    }
  }

  console.log('[financial-anomalies] Scan finished', {
    janela_dias: summary.janela_dias,
    anomalias: summary.anomalias,
    novos: summary.novos,
    emails_enviados: summary.emails_enviados,
    emails_falhos: summary.emails_falhos,
  });
  return summary;
}
