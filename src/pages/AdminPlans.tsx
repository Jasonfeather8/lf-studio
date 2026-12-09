import { FormEvent, useEffect, useState } from 'react';
import { Check, CreditCard, Edit2, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/Modal';
import {
  useCreatePlanMutation,
  useDeletePlanMutation,
  usePlansQuery,
  useReplacePlanFeaturesMutation,
  useUpdatePlanMutation,
} from '@/hooks';
import { useUIStore } from '@/store/uiStore';
import { Plan, PlanWithFeatures } from '@/types';
import { FeatureInput, PlanInput } from '@/services/planService';

type FeatureDraft = { label: string; feature_key: string; enabled: boolean };
type PlanForm = {
  name: string;
  code: string;
  description: string;
  price_monthly: string;
  price_yearly: string;
  max_patients: string;
  unlimited: boolean;
  is_active: boolean;
  is_featured: boolean;
  sort_order: string;
  audience: string;
  asaas_plan_ref: string | null;
};

const emptyForm: PlanForm = {
  name: '', code: '', description: '', price_monthly: '', price_yearly: '', max_patients: '',
  unlimited: false, is_active: true, is_featured: false, sort_order: '0', audience: 'professional', asaas_plan_ref: null,
};

const inputClass = 'w-full rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-2.5 text-sm text-slate-900 dark:text-white outline-none focus:border-teal-500';
const labelClass = 'block text-xs font-bold text-slate-600 dark:text-neutral-300 mb-1.5';
const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Não foi possível concluir a operação.';

function formFromPlan(plan?: PlanWithFeatures): { form: PlanForm; features: FeatureDraft[] } {
  if (!plan) return { form: { ...emptyForm }, features: [] };
  return {
    form: {
      name: plan.name,
      code: plan.code,
      description: plan.description ?? '',
      price_monthly: String(plan.price_monthly),
      price_yearly: plan.price_yearly === null ? '' : String(plan.price_yearly),
      max_patients: plan.max_patients === null ? '' : String(plan.max_patients),
      unlimited: plan.max_patients === null,
      is_active: plan.is_active,
      is_featured: plan.is_featured,
      sort_order: String(plan.sort_order),
      audience: plan.audience,
      asaas_plan_ref: plan.asaas_plan_ref,
    },
    features: plan.features.map((feature) => ({
      label: feature.label,
      feature_key: feature.feature_key,
      enabled: feature.enabled,
    })),
  };
}

export default function AdminPlans() {
  const { data: plans, isLoading, error } = usePlansQuery();
  const createPlan = useCreatePlanMutation();
  const updatePlan = useUpdatePlanMutation();
  const deletePlan = useDeletePlanMutation();
  const replaceFeatures = useReplacePlanFeaturesMutation();
  const openDeleteModal = useUIStore((state) => state.openDeleteModal);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanWithFeatures | null>(null);
  const [form, setForm] = useState<PlanForm>({ ...emptyForm });
  const [features, setFeatures] = useState<FeatureDraft[]>([]);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (isModalOpen) {
      const draft = formFromPlan(editingPlan ?? undefined);
      setForm(draft.form);
      setFeatures(draft.features);
      setFormError('');
    }
  }, [isModalOpen, editingPlan]);

  const openNewPlan = () => {
    setEditingPlan(null);
    setIsModalOpen(true);
  };

  const openEditPlan = (plan: PlanWithFeatures) => {
    setEditingPlan(plan);
    setIsModalOpen(true);
  };

  const savePlan = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    try {
      const input: PlanInput = {
        name: form.name.trim(),
        code: form.code.trim(),
        description: form.description.trim() || null,
        audience: form.audience,
        price_monthly: Number(form.price_monthly),
        price_yearly: form.price_yearly === '' ? null : Number(form.price_yearly),
        max_patients: form.unlimited ? null : Number(form.max_patients),
        is_active: form.is_active,
        is_featured: form.is_featured,
        sort_order: Number(form.sort_order),
        asaas_plan_ref: form.asaas_plan_ref,
      };
      let plan: Plan;
      if (editingPlan) {
        plan = await updatePlan.mutateAsync({ id: editingPlan.id, updates: input });
      } else {
        plan = await createPlan.mutateAsync(input);
      }
      const featureInputs: FeatureInput[] = features.map((feature, index) => ({
        label: feature.label.trim(),
        feature_key: feature.feature_key.trim(),
        enabled: feature.enabled,
        limit_value: null,
        sort_order: index,
      })).filter((feature) => feature.label && feature.feature_key);
      await replaceFeatures.mutateAsync({ planId: plan.id, features: featureInputs });
      setIsModalOpen(false);
      setEditingPlan(null);
    } catch (saveError) {
      setFormError(errorText(saveError));
    }
  };

  const confirmDelete = (plan: PlanWithFeatures) => {
    openDeleteModal('Excluir plano?', `O plano “${plan.name}” será removido permanentemente.`, () => {
      deletePlan.mutate(plan.id);
    });
  };

  const savePending = createPlan.isPending || updatePlan.isPending || replaceFeatures.isPending;

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-neutral-800 pb-6">
        <div>
          <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400 font-bold text-xs uppercase tracking-wider mb-1">
            <ShieldCheck size={16} />
            <span>Painel Super Admin</span>
          </div>
          <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">Planos &amp; Assinaturas</h1>
          <p className="text-slate-500 dark:text-neutral-400 text-xs font-semibold mt-1">Gerencie preços, benefícios e limites dos planos.</p>
        </div>
        <Button onClick={openNewPlan} icon={<Plus size={16} />}>Novo Plano</Button>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/30 p-4 text-sm font-semibold text-red-700 dark:text-red-400">Erro ao carregar planos: {errorText(error)}</p>}
      {updatePlan.error && <p role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/30 p-4 text-sm font-semibold text-red-700 dark:text-red-400">Erro ao atualizar plano: {errorText(updatePlan.error)}</p>}
      {deletePlan.error && <p role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/30 p-4 text-sm font-semibold text-red-700 dark:text-red-400">Erro ao excluir plano: {errorText(deletePlan.error)}</p>}

      {isLoading ? (
        <div className="text-center py-12 text-slate-400 text-xs font-bold animate-pulse">Carregando planos...</div>
      ) : plans?.length ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {plans.map((plan) => (
            <article key={plan.id} className="bg-white dark:bg-neutral-900 rounded-3xl border border-slate-100 dark:border-neutral-800 shadow-sm p-6 flex flex-col gap-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xl font-black text-slate-900 dark:text-white">{plan.name}</h2>
                    {plan.is_featured && <span className="rounded-full bg-amber-100 dark:bg-amber-900/30 px-2.5 py-1 text-[10px] font-black uppercase text-amber-700 dark:text-amber-400">Destaque</span>}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1">{plan.description}</p>
                </div>
                <CreditCard className="w-5 h-5 text-teal-600 shrink-0" />
              </div>

              <div className="space-y-1">
                <p className="text-2xl font-black text-slate-900 dark:text-white">{money(plan.price_monthly)}<span className="text-sm font-semibold text-slate-400">/mês</span></p>
                {plan.price_yearly !== null && <p className="text-xs font-semibold text-slate-500 dark:text-neutral-400">Anual: {money(plan.price_yearly)}/ano</p>}
                <p className="text-xs font-semibold text-slate-500 dark:text-neutral-400">Limite de pacientes: {plan.max_patients ?? 'Ilimitado'}</p>
              </div>

              <div className="flex items-center justify-between border-y border-slate-100 dark:border-neutral-800 py-3">
                <span className="text-xs font-bold text-slate-600 dark:text-neutral-300">Plano ativo</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={plan.is_active}
                  aria-label={`Ativar ou desativar ${plan.name}`}
                  disabled={updatePlan.isPending}
                  onClick={() => updatePlan.mutate({ id: plan.id, updates: { is_active: !plan.is_active } })}
                  className={`w-11 h-6 rounded-full p-1 transition-colors ${plan.is_active ? 'bg-teal-600' : 'bg-slate-300 dark:bg-neutral-700'}`}
                ><span className={`block w-4 h-4 rounded-full bg-white transition-transform ${plan.is_active ? 'translate-x-5' : ''}`} /></button>
              </div>

              <ul className="space-y-2 flex-1">
                {plan.features.map((feature) => (
                  <li key={feature.id} className={`flex items-start gap-2 text-xs ${feature.enabled ? 'text-slate-700 dark:text-neutral-300' : 'text-slate-400 line-through'}`}>
                    {feature.enabled ? <Check className="w-4 h-4 text-teal-600 shrink-0" /> : <X className="w-4 h-4 shrink-0" />}
                    <span>{feature.label}</span>
                  </li>
                ))}
              </ul>

              <div className="flex gap-2 pt-1">
                <Button variant="secondary" size="sm" className="flex-1" icon={<Edit2 size={14} />} onClick={() => openEditPlan(plan)}>Editar</Button>
                <Button variant="danger" size="sm" className="flex-1" icon={<Trash2 size={14} />} onClick={() => confirmDelete(plan)}>Excluir</Button>
              </div>
            </article>
          ))}
        </div>
      ) : !error ? (
        <div className="rounded-3xl border border-dashed border-slate-300 dark:border-neutral-700 p-12 text-center text-sm font-semibold text-slate-500">Nenhum plano cadastrado.</div>
      ) : null}

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title={editingPlan ? 'Editar Plano' : 'Novo Plano'} maxWidth="xl">
        <form onSubmit={savePlan} className="space-y-5 pb-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="sm:col-span-2"><span className={labelClass}>Nome</span><input className={inputClass} required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
            <label><span className={labelClass}>Código</span><input className={inputClass} required disabled={!!editingPlan} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} /></label>
            <label><span className={labelClass}>Ordem</span><input className={inputClass} type="number" required value={form.sort_order} onChange={(event) => setForm({ ...form, sort_order: event.target.value })} /></label>
            <label className="sm:col-span-2"><span className={labelClass}>Descrição</span><textarea className={`${inputClass} min-h-20 resize-y`} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
            <label><span className={labelClass}>Preço mensal (R$)</span><input className={inputClass} type="number" min="0" step="0.01" required value={form.price_monthly} onChange={(event) => setForm({ ...form, price_monthly: event.target.value })} /></label>
            <label><span className={labelClass}>Preço anual (R$)</span><input className={inputClass} type="number" min="0" step="0.01" value={form.price_yearly} onChange={(event) => setForm({ ...form, price_yearly: event.target.value })} /></label>
            <label className="sm:col-span-2"><span className={labelClass}>Limite de pacientes</span><input className={inputClass} type="number" min="0" disabled={form.unlimited} value={form.max_patients} onChange={(event) => setForm({ ...form, max_patients: event.target.value })} /></label>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-neutral-300">
            <input type="checkbox" checked={form.unlimited} onChange={(event) => setForm({ ...form, unlimited: event.target.checked })} className="accent-teal-600" /> Ilimitado
          </label>
          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-neutral-300"><input type="checkbox" checked={form.is_active} onChange={(event) => setForm({ ...form, is_active: event.target.checked })} className="accent-teal-600" /> Ativo</label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-neutral-300"><input type="checkbox" checked={form.is_featured} onChange={(event) => setForm({ ...form, is_featured: event.target.checked })} className="accent-teal-600" /> Destaque</label>
          </div>

          <section className="space-y-3 border-t border-slate-100 dark:border-neutral-800 pt-5">
            <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-black text-slate-900 dark:text-white">Benefícios</h3><Button type="button" variant="secondary" size="sm" icon={<Plus size={14} />} onClick={() => setFeatures([...features, { label: '', feature_key: '', enabled: true }])}>Adicionar</Button></div>
            {features.map((feature, index) => (
              <div key={index} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 items-end rounded-xl bg-slate-50 dark:bg-neutral-800/50 p-3">
                <label><span className={labelClass}>Benefício</span><input className={inputClass} value={feature.label} onChange={(event) => setFeatures(features.map((row, rowIndex) => rowIndex === index ? { ...row, label: event.target.value } : row))} /></label>
                <label><span className={labelClass}>Chave</span><input className={inputClass} value={feature.feature_key} onChange={(event) => setFeatures(features.map((row, rowIndex) => rowIndex === index ? { ...row, feature_key: event.target.value } : row))} /></label>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-neutral-300 pb-2"><input type="checkbox" checked={feature.enabled} onChange={(event) => setFeatures(features.map((row, rowIndex) => rowIndex === index ? { ...row, enabled: event.target.checked } : row))} className="accent-teal-600" /> Ativo</label>
                <Button type="button" variant="danger" size="icon" aria-label="Remover benefício" onClick={() => setFeatures(features.filter((_, rowIndex) => rowIndex !== index))}><X size={16} /></Button>
              </div>
            ))}
          </section>

          {formError && <p role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/30 p-3 text-xs font-semibold text-red-700 dark:text-red-400">{formError}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 dark:border-neutral-800 pt-4">
            <Button type="button" variant="secondary" onClick={() => setIsModalOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={savePending}>{savePending ? 'Salvando...' : 'Salvar Plano'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
