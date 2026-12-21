/**
 * LF Studio Type System (Database Mirror Schema)
 * All interfaces correspond exactly to tables and columns for future Supabase connection.
 */

export type UserRole = 'physio' | 'patient' | 'client' | 'admin' | 'super_admin';

export interface Profile {
  id: string; // UUID, references auth.users
  role: UserRole;
  physio_id?: string | null; // Added for multi-tenancy
  nome_completo: string;
  documento_cpf: string;
  email?: string;
  avatar_url: string;
  telefone: string;
  created_at: string;
}

export interface Patient {
  id: string; // UUID
  profile_id: string; // FK to Profile
  physio_id: string; // FK to Profile (physio)
  patologia_principal: string;
  observacoes_clinicas: string;
  status: 'ativo' | 'inativo'; // Soft Delete
}

export type ExerciseDifficulty = 'facil' | 'intermediario' | 'avancado';

export interface Exercise {
  id: string; // UUID
  physio_id: string | null; // FK to Profile (physio), null for global base exercises
  nome: string;
  descricao: string;
  midia_url: string;
  tags_aparelho: string[]; // JSONB in DB
  tags_patologia: string[]; // JSONB in DB
  tags_objetivo: string[]; // JSONB in DB
  status: 'ativo' | 'inativo'; // Soft Delete
  nivel_dificuldade: ExerciseDifficulty | null; // null quando o nível não foi informado
}

/** Resultado da busca de exercícios por patologia (RPC ai_get_exercises_by_pathology). */
export interface ExercisePathologyMatch {
  id: string;
  nome: string;
  descricao: string;
  tags_aparelho: string[];
  tags_patologia: string[];
  tags_objetivo: string[];
  escopo: 'clinica' | 'global';
  tem_video: boolean;
  correspondencia: 'etiqueta' | 'etiqueta_aproximada' | 'nome' | 'descricao';
}

export type BunnyVideoStatusLabel = 'Enviando' | 'Processando' | 'Concluído' | 'Erro' | 'Indisponível';

export interface BunnyVideo {
  id: string;
  exercise_id: string;
  bunny_video_id: string;
  bunny_library_id: string;
  bunny_status: number;
  bunny_status_label: BunnyVideoStatusLabel;
  thumbnail_url?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BunnyUploadAuthorization {
  videoId: string;
  libraryId: string;
  authorizationSignature: string;
  authorizationExpire: number;
}

export interface Prescription {
  id: string; // UUID
  patient_id: string; // FK to Patient
  physio_id: string; // FK to Profile (physio)
  titulo: string;
  data_inicio: string;
  data_fim: string;
  dias_semana: number[]; // Array of weekdays (0-6)
  status: 'ativo' | 'arquivado' | 'excluido'; // Soft Delete
  created_at: string;
}

export interface PrescriptionExercise {
  id: string; // UUID
  prescription_id: string; // FK to Prescription
  exercise_id: string; // FK to Exercise
  series: number;
  repeticoes: number;
  tempo_descanso: number; // in seconds
  local_execucao: 'estúdio' | 'casa';
  ordem: number;
  dias_semana?: number[]; // Optional per-exercise weekdays
  observacoes?: string;
}

export interface PatientAdherence {
  id: string; // UUID
  prescription_exercise_id: string; // FK to PrescriptionExercise
  patient_id: string; // FK to Patient
  data_execucao: string; // ISO date string
  status_sincronizacao: boolean; // For offline-first queuing
  borg_rating?: number; // Added: Scale 1-10
  dor_relato?: string;
  sentiu_dor: boolean;
}



export interface PatientExam {
  id: string; // UUID
  patient_id: string; // FK to Patient
  titulo: string;
  arquivo_url: string;
  data_upload: string; // ISO date string
  status_sincronizacao: boolean;
}



export interface PainAlert {
  id: string;
  patientId: string;
  prescriptionId?: string;
  name: string;
  eva: number;
  patologia: string;
  relato: string;
  data: string;
  time?: string;
  avatar: string;
}

export interface AbandonmentAlert {
  id: string;
  patientId: string;
  patientName: string;
  avatar: string;
  severidade: 'baixa' | 'media' | 'alta' | 'critica';
  titulo: string;
  descricao: string;
  score: number;
  acaoSugerida: string;
  createdAt: string;
}

export interface ChurnRiskAlert {
  id: string;
  profileId: string;
  clinicaNome: string;
  avatar: string;
  plano: string;
  severidade: 'baixa' | 'media' | 'alta' | 'critica';
  score: number;
  descricao: string;
  acaoSugerida: string;
  createdAt: string;
}

export type FinancialAnomalyKind = 'falhas_cobranca' | 'estorno' | 'chargeback' | 'cancelamento_rapido';

export interface FinancialAnomalyAlert {
  id: string;
  profileId: string | null;
  clinicaNome: string;
  avatar: string;
  plano: string;
  tipo: FinancialAnomalyKind;
  tipoLabel: string;
  severidade: 'baixa' | 'media' | 'alta' | 'critica';
  titulo: string;
  descricao: string;
  valor: number | null;
  createdAt: string;
}

export type BillingEnvironmentName = 'producao' | 'sandbox' | 'nao_configurado';

export interface BillingEnvironment {
  ambiente: BillingEnvironmentName;
  url_base: string | null;
  url_checkout: string | null;
  chave_configurada: boolean;
  token_webhook_configurado: boolean;
}

export interface DashboardChartData {
  label: string;
  pct: number;
  completed: number;
  prescribed: number;
}

export interface RecentWorkout {
  id: string;
  patientId: string;
  name: string;
  protocol: string;
  date: string;
  time: string;
  status: string;
  avatar: string;
}

/* ------------------------------------------------------------------ *
 * Módulo de Inteligência Artificial
 * ------------------------------------------------------------------ */

export type AiChatMessageRole = 'user' | 'assistant';

/** Habilidade executada durante uma resposta, exibida de forma discreta. */
export interface AiChatToolRun {
  name: string;
  ok: boolean;
}

export interface AiChatMessage {
  id: string;
  role: AiChatMessageRole;
  content: string;
  created_at: string;
  tools?: AiChatToolRun[];
}

/** Etapas informadas pela função de chat enquanto ela trabalha. */
export type AiChatStage = 'thinking' | 'tool_call' | 'tool_result' | 'reading_document';

/** Uma etapa do trabalho da IA, mostrada na tela enquanto a resposta é montada. */
export interface AiChatStep {
  id: string;
  stage: AiChatStage;
  label: string;
  done: boolean;
}

/** Aviso de reconexão: a IA está tentando de novo. */
export interface AiChatRetryNotice {
  attempt: number;
  maxAttempts: number;
}

export interface AiChatError {
  code: string;
  message: string;
  retryable: boolean;
}

/** Conversa do usuário com a inteligência artificial. */
export interface AiConversation {
  id: string;
  title: string;
  created_at: string;
  last_activity_at: string;
}

/** Preferências que o próprio usuário define para a sua IA. */
export interface AiUserSettings {
  /** Nome com que a IA se apresenta. Vazio usa a identidade padrão do sistema. */
  assistant_name: string;
  /** Preferências de tom, estilo e contexto. Não substitui as regras internas. */
  custom_prompt: string;
}

/** Tipos de gráfico aceitos no bloco `grafico` da resposta. */
export type AiChartType = 'rosca' | 'pizza' | 'barras_verticais' | 'barras_horizontais' | 'linha';

export interface AiChartPoint {
  rotulo: string;
  valor: number;
}

/**
 * Contrato do bloco de código `grafico`: a inteligência artificial devolve
 * apenas este JSON e a tela monta o gráfico correspondente.
 */
export interface AiChartSpec {
  tipo: AiChartType;
  titulo?: string;
  /** Rótulo do eixo horizontal — usado nos tipos de barras. */
  eixo_x?: string;
  /** Rótulo do eixo vertical — usado nos tipos de barras. */
  eixo_y?: string;
  unidade?: string;
  dados: AiChartPoint[];
}

/* ------------------------------------------------------------------ *
 * Módulo de planos e assinaturas
 * ------------------------------------------------------------------ */

/** Plano comercial oferecido ao profissional (ou interno, fora da vitrine). */
export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  audience: string;
  price_monthly: number;
  price_yearly: number | null;
  max_patients: number | null;
  is_active: boolean;
  is_featured: boolean;
  sort_order: number;
  asaas_plan_ref: string | null;
  created_at: string;
  updated_at: string;
}

/** Benefício exibido na comparação entre planos. */
export interface PlanFeature {
  id: string;
  plan_id: string;
  feature_key: string;
  label: string;
  enabled: boolean;
  limit_value: number | null;
  sort_order: number;
  created_at: string;
}

/** Plano com os benefícios já agrupados — usado na gestão de planos. */
export interface PlanWithFeatures extends Plan {
  features: PlanFeature[];
}

/** Dados de uma semana no laudo de evolução. */
export interface EvolutionReportWeek {
  rotulo: string;
  inicio: string;
  fim: string;
  sessoes: number;
  esperadas: number;
  adesao: number;
  media_borg: number;
  episodios_dor: number;
}

/** Indicadores consolidados do período analisado. */
export interface EvolutionReportTotals {
  sessoes: number;
  dias_esperados: number;
  adesao: number;
  registros: number;
  media_borg: number;
  registros_com_dor: number;
}

/** Laudo clínico de evolução com dados da RPC e análise textual. */
export interface EvolutionReport {
  gerado_em: string;
  paciente: { nome: string | null; patologia_principal: string | null };
  profissional: { nome: string | null };
  janela_semanas: number;
  periodo: { inicio: string; fim: string };
  totais: EvolutionReportTotals;
  semanas: EvolutionReportWeek[];
  observacoes_dor: string[];
  analise: {
    resumo: string;
    destaques: string[];
    recomendacoes: string[];
    conclusao: string;
  };
}
