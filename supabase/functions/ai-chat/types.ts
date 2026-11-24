import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

export type AppRole = 'admin' | 'super_admin';

export interface RequesterContext {
  papel: AppRole;
  usuario: {
    id: string;
    nome_completo: string;
    email: string;
  };
  clinica: Record<string, unknown>;
}

export interface ToolAttachment {
  filename: string;
  mimeType: string;
  base64: string;
}

export interface ToolOutcome {
  /** Objeto devolvido à IA como resultado da ferramenta. */
  payload: Record<string, unknown>;
  errorCode?: string;
  errorMessage?: string;
  attachment?: ToolAttachment;
}

export interface ToolContext {
  role: AppRole;
  userId: string;
  /** Cliente com o JWT do usuário: é o que dá identidade às funções do banco. */
  dbUser: SupabaseClient;
  /** Cliente com service_role: apenas para Storage, Auth admin e conversas. */
  dbAdmin: SupabaseClient;
}

export interface ChatMessageRow {
  id: string;
  role: string;
  content: string;
  tool_calls: unknown;
  created_at: string;
}
