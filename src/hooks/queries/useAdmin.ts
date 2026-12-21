import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService } from '@/services/adminService';

export const ADMIN_KEYS = {
  CHURN_RISK_ALERTS: ['admin', 'churn_risk_alerts'],
  FINANCIAL_ANOMALY_ALERTS: ['admin', 'financial_anomaly_alerts'],
  BILLING_ENVIRONMENT: ['admin', 'billing_environment'],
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

export function useFinancialAnomalyAlertsQuery() {
  return useQuery({
    queryKey: ADMIN_KEYS.FINANCIAL_ANOMALY_ALERTS,
    queryFn: () => adminService.getFinancialAnomalyAlerts(),
  });
}

export function useBillingEnvironmentQuery() {
  return useQuery({
    queryKey: ADMIN_KEYS.BILLING_ENVIRONMENT,
    queryFn: () => adminService.getBillingEnvironment(),
  });
}

export function useDismissFinancialAnomalyAlertMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminService.dismissFinancialAnomalyAlert(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ADMIN_KEYS.FINANCIAL_ANOMALY_ALERTS }),
  });
}
