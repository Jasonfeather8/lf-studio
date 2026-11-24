import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, Loader2, Save, Sparkles } from 'lucide-react';
import { useAiSettingsQuery, useSaveAiSettingsMutation } from '../../hooks/queries/useAiSettings';

const NAME_MAX_LENGTH = 60;
const PROMPT_MAX_LENGTH = 4000;

const FIELD_CLASS =
  'w-full bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-white text-sm rounded-xl px-4 py-3 focus:outline-none focus:border-[#0a5c4e] dark:focus:border-[#52bfa6] focus:ring-1 focus:ring-[#0a5c4e] dark:focus:ring-[#52bfa6] transition-all disabled:opacity-60';

/**
 * Preferências da inteligência artificial do próprio usuário. O que é gravado
 * aqui chega à IA como um bloco separado das regras internas do sistema.
 */
export default function AiSettingsCard() {
  const { data, isLoading } = useAiSettingsQuery();
  const saveMutation = useSaveAiSettingsMutation();

  const [assistantName, setAssistantName] = useState('');
  const [customPrompt, setCustomPrompt] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!data) return;
    setAssistantName(data.assistant_name);
    setCustomPrompt(data.custom_prompt);
  }, [data]);

  const handleSave = async () => {
    setSaved(false);

    try {
      await saveMutation.mutateAsync({ assistant_name: assistantName, custom_prompt: customPrompt });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 3000);
    } catch {
      // A falha aparece pelo estado da mutação, logo abaixo do botão.
    }
  };

  const isBusy = isLoading || saveMutation.isPending;

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-150 dark:border-neutral-800 rounded-3xl p-6 shadow-sm max-w-2xl">
      <div className="flex items-center gap-3 mb-6 border-b border-neutral-100 dark:border-neutral-800 pb-4">
        <div className="w-10 h-10 bg-teal-50 dark:bg-teal-900/20 text-[#0a5c4e] dark:text-[#52bfa6] rounded-xl flex items-center justify-center">
          <Sparkles className="w-5 h-5" />
        </div>
        <div>
          <h3 className="font-bold text-neutral-800 dark:text-white">Inteligência Artificial</h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Personalize a IA da sua conta. Estas preferências valem só para você.
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1.5 ml-1">
            Nome da IA
          </label>
          <input
            type="text"
            value={assistantName}
            onChange={(e) => setAssistantName(e.target.value)}
            disabled={isBusy}
            maxLength={NAME_MAX_LENGTH}
            placeholder="Ex.: Sofia"
            className={FIELD_CLASS}
          />
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1.5 ml-1 leading-relaxed">
            Como você quer chamá-la. É com esse nome que ela se apresenta nas respostas. Em branco,
            ela usa o nome padrão do sistema.
          </p>
        </div>

        <div>
          <div className="flex items-end justify-between gap-3 mb-1.5">
            <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 ml-1">
              Instruções personalizadas
            </label>
            <span className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500">
              {customPrompt.length}/{PROMPT_MAX_LENGTH}
            </span>
          </div>
          <textarea
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            disabled={isBusy}
            maxLength={PROMPT_MAX_LENGTH}
            rows={5}
            placeholder="Ex.: Fale de forma direta, sem rodeios. Somos uma clínica focada em reabilitação pós-cirúrgica e atendemos apenas adultos."
            className={`${FIELD_CLASS} resize-y leading-relaxed`}
          />
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1.5 ml-1 leading-relaxed">
            Preferências de tom, estilo e informações da sua clínica. Isso é enviado como um bloco
            separado: não substitui as regras internas do sistema, nem o escopo de acesso aos dados.
          </p>
        </div>

        <div className="flex items-center justify-end gap-4 pt-2">
          {saved && (
            <motion.p
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-xs text-green-600 dark:text-green-400 font-bold"
            >
              Preferências salvas!
            </motion.p>
          )}

          {saveMutation.isError && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 font-bold">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{(saveMutation.error as Error)?.message ?? 'Não foi possível salvar.'}</span>
            </p>
          )}

          <button
            onClick={() => void handleSave()}
            disabled={isBusy}
            className="px-6 py-2.5 bg-[#0a5c4e] hover:bg-[#07473c] dark:bg-[#52bfa6] dark:text-neutral-950 text-white rounded-xl text-sm font-bold shadow-sm transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {isBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Salvar Preferências</span>
          </button>
        </div>
      </div>
    </div>
  );
}
