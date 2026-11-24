import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { aiSettingsService } from '../../services/aiSettingsService';
import { AiUserSettings } from '../../types';
import { KEYS } from '../keys';

export function useAiSettingsQuery() {
  return useQuery({
    queryKey: KEYS.AI_SETTINGS,
    queryFn: () => aiSettingsService.get(),
  });
}

export function useSaveAiSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settings: AiUserSettings) => aiSettingsService.save(settings),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.AI_SETTINGS }),
  });
}
