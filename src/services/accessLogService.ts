import { supabase } from '@/integrations/supabase/client';

// Garante um registro por carregamento de página, mesmo com refresh de token.
let lastLoggedProfileId: string | null = null;

export const accessLogService = {
  /** Registra o acesso do usuário autenticado (uma vez por sessão de página). */
  logSession: async (profileId: string): Promise<void> => {
    if (!profileId || lastLoggedProfileId === profileId) return;
    lastLoggedProfileId = profileId;

    const { error } = await supabase.from('app_access_logs').insert({
      profile_id: profileId,
      path: typeof window !== 'undefined' ? window.location.pathname : null,
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : null,
    });

    if (error) {
      console.warn('[accessLog] Falha ao registrar acesso:', error.message);
      lastLoggedProfileId = null;
    }
  },
};
