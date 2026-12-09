import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { planService, FeatureInput, PlanInput } from '@/services/planService';
import { KEYS } from '../keys';

export function usePlansQuery() {
  return useQuery({ queryKey: KEYS.PLANS, queryFn: planService.getAll });
}

export function useCreatePlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PlanInput) => planService.create(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.PLANS }),
  });
}

export function useUpdatePlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<PlanInput> }) => planService.update(id, updates),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.PLANS }),
  });
}

export function useDeletePlanMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => planService.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.PLANS }),
  });
}

export function useReplacePlanFeaturesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, features }: { planId: string; features: FeatureInput[] }) =>
      planService.replaceFeatures(planId, features),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.PLANS }),
  });
}
