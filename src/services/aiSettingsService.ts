import { supabase } from '@/integrations/supabase/client';
import { AiUserSettings } from '../types';
import { requireUserId } from './session';

export const aiSettingsService = {
  /**
   * Preferências da IA do próprio usuário. O RLS já restringe a leitura ao dono,
   * então existe no máximo uma linha. Sem nada gravado, devolve os padrões.
   */
  get: async (): Promise<AiUserSettings> => {
    const { data, error } = await supabase
      .from('ai_user_settings')
      .select('assistant_name, custom_prompt')
      .maybeSingle();

    if (error) throw error;

    return {
      assistant_name: (data?.assistant_name ?? '') as string,
      custom_prompt: (data?.custom_prompt ?? '') as string,
    };
  },

  save: async (settings: AiUserSettings): Promise<void> => {
    const userId = await requireUserId();

    const { error } = await supabase.from('ai_user_settings').upsert(
      {
        user_id: userId,
        assistant_name: settings.assistant_name.trim(),
        custom_prompt: settings.custom_prompt.trim(),
      },
      { onConflict: 'user_id' },
    );

    if (error) throw error;
  },
};
