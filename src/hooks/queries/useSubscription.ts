import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { subscriptionService } from '@/services/subscriptionService';
import { KEYS } from '../keys';
import { useActivePatientCountQuery } from './usePatients';

export function useMySubscriptionQuery() {
  return useQuery({ queryKey: KEYS.SUBSCRIPTION, queryFn: subscriptionService.getMine });
}

export function useMyPlanLimits(physioId?: string) {
  const { data: mine, isLoading: subscriptionLoading } = useMySubscriptionQuery();
  const { data: count = 0, isLoading: countLoading } = useActivePatientCountQuery(physioId);
  const { data: plans, isLoading: plansLoading } = useAvailablePlansQuery();
  const plan = mine?.plan ?? plans?.find((item) => item.code === 'free') ?? null;
  const limit = plan?.max_patients ?? null;
  const isUnlimited = limit == null;
  const reached = !isUnlimited && count >= limit;
  const remaining = isUnlimited ? null : Math.max(0, limit - count);

  return { plan, limit, count, isUnlimited, reached, remaining, isLoading: subscriptionLoading || countLoading || plansLoading };
}

export function useAvailablePlansQuery() {
  return useQuery({ queryKey: [...KEYS.PLANS, 'available'], queryFn: subscriptionService.getAvailablePlans });
}

export function useMyPaymentsQuery(subscriptionId?: string) {
  return useQuery({
    queryKey: [...KEYS.MY_PAYMENTS, subscriptionId],
    queryFn: () => subscriptionService.getPayments(subscriptionId!),
    enabled: !!subscriptionId,
  });
}

export function useStartCheckoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: subscriptionService.startCheckout,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: KEYS.SUBSCRIPTION });
      await queryClient.invalidateQueries({ queryKey: KEYS.MY_PAYMENTS });
    },
  });
}

export function useCancelSubscriptionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: subscriptionService.cancel,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: KEYS.SUBSCRIPTION });
      await queryClient.invalidateQueries({ queryKey: KEYS.MY_PAYMENTS });
    },
  });
}
