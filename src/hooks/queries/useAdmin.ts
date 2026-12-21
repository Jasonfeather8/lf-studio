import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService } from '@/services/adminService';

export const ADMIN_KEYS = {
  CHURN_RISK_ALERTS: ['admin', 'churn_risk_alerts'],
};

export function useChurnRiskAlertsQuery() {
  return useQuery({
    queryKey: ADMIN_KEYS.CHURN_RISK_ALERTS,
    queryFn: () => adminService.getChurnRiskAlerts(),
  });
}

export function useDismissChurnRiskAlertMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminService.dismissChurnRiskAlert(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADMIN_KEYS.CHURN_RISK_ALERTS }),
  });
}
