import { supabase } from '@/integrations/supabase/client';
import { Plan, PlanFeature, PlanWithFeatures } from '@/types';

export type PlanInput = Omit<Plan, 'id' | 'created_at' | 'updated_at'>;
export type FeatureInput = Pick<PlanFeature, 'feature_key' | 'label' | 'enabled' | 'limit_value' | 'sort_order'>;

/** Leitura e manutenção do catálogo de planos e dos seus benefícios. */
export const planService = {
  getAll: async (): Promise<PlanWithFeatures[]> => {
    const [{ data: plans, error: plansError }, { data: features, error: featuresError }] = await Promise.all([
      supabase.from('plans').select('*').order('sort_order'),
      supabase.from('plan_features').select('*').order('sort_order'),
    ]);

    if (plansError) throw plansError;
    if (featuresError) throw featuresError;

    const groupedFeatures = new Map<string, PlanFeature[]>();
    (features as PlanFeature[]).forEach((feature) => {
      const planFeatures = groupedFeatures.get(feature.plan_id) ?? [];
      planFeatures.push(feature);
      groupedFeatures.set(feature.plan_id, planFeatures);
    });

    return (plans as Plan[]).map((plan) => ({
      ...plan,
      features: groupedFeatures.get(plan.id) ?? [],
    }));
  },

  create: async (input: PlanInput): Promise<Plan> => {
    const { data, error } = await supabase.from('plans').insert(input).select().single();
    if (error) throw error;
    return data as Plan;
  },

  update: async (id: string, updates: Partial<PlanInput>): Promise<Plan> => {
    const { data, error } = await supabase.from('plans').update(updates).eq('id', id).select().single();
    if (error) throw error;
    return data as Plan;
  },

  remove: async (id: string): Promise<void> => {
    const { error } = await supabase.from('plans').delete().eq('id', id);
    if (error) throw error;
  },

  replaceFeatures: async (planId: string, features: FeatureInput[]): Promise<void> => {
    const { error: deleteError } = await supabase.from('plan_features').delete().eq('plan_id', planId);
    if (deleteError) throw deleteError;

    if (features.length > 0) {
      const { error: insertError } = await supabase.from('plan_features').insert(
        features.map((feature) => ({ ...feature, plan_id: planId })),
      );
      if (insertError) throw insertError;
    }
  },
};
