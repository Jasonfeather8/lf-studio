import { supabase } from '@/integrations/supabase/client';

/**
 * Identificador do usuário da sessão atual. É o mesmo valor que as políticas de
 * RLS comparam com `auth.uid()`, então gravar com ele mantém o dado no dono.
 */
export const requireUserId = async (): Promise<string> => {
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;

  if (!userId) {
    throw new Error('Sua sessão expirou. Entre novamente para continuar.');
  }

  return userId;
};
