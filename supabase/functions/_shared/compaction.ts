import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { readModels, requestChatCompletion } from './openai.ts';

/** Dispara a compactação quando a janela passa destes limites. */
const COMPACT_AFTER_MESSAGES = 30;
const COMPACT_AFTER_CHARS = 40_000;
/** Quantas mensagens recentes continuam sendo enviadas na íntegra. */
const KEEP_RECENT_MESSAGES = 10;
/** Teto de mensagens dobradas em uma única compactação. */
const FOLD_BATCH = 200;
const SCAN_LIMIT = FOLD_BATCH + KEEP_RECENT_MESSAGES;
const MAX_LIST_ITEMS = 12;
const MAX_ITEM_LENGTH = 240;

interface MessageRow {
  id: string;
  role: string;
  content: string;
  created_at: string;
}

export interface CompactedState {
  resumo: string;
  fatos: string[];
  decisoes: string[];
  restricoes: string[];
  pacientes: Array<{ id: string; nome: string }>;
  documentos: Array<{ id: string; titulo: string }>;
  pendencias: string[];
}

const COMPACTION_SYSTEM_PROMPT = `Você mantém a memória de longo prazo de uma conversa entre um profissional de fisioterapia e a inteligência artificial do sistema LF Studio.

Você recebe o estado já compactado (pode estar vazio) e um trecho da conversa que ainda não foi compactado. Sua tarefa é devolver o estado **atualizado**, que substituirá o anterior. Depois disso, o trecho original deixa de ser enviado ao modelo — portanto o estado precisa conter tudo que ainda for útil.

Regras:
1. Não invente nada. Registre apenas o que aparece no estado anterior ou no trecho novo.
2. Preserve identificadores exatamente como aparecem: identificadores de pacientes, prescrições e exames. Nunca altere, complete ou invente um identificador.
3. Descarte o que perdeu valor: saudações, texto de formatação, explicações genéricas sobre o sistema, repetições.
4. Mantenha o que tem valor duradouro: quem é o paciente em questão, o que foi decidido, o que foi gravado, o que ficou pendente, restrições e preferências declaradas pelo profissional.
5. Ao atualizar uma informação, substitua a antiga em vez de manter as duas.
6. Escreva em português do Brasil, em frases curtas e objetivas.

Responda **somente** com um objeto JSON neste formato:

{
  "resumo": "até 3 frases sobre o que a conversa trata",
  "fatos": ["fato relevante sobre pacientes, clínica ou contexto"],
  "decisoes": ["decisão tomada ou registro gravado"],
  "restricoes": ["restrição, preferência ou condição declarada pelo profissional"],
  "pacientes": [{ "id": "identificador exato", "nome": "nome do paciente" }],
  "documentos": [{ "id": "identificador exato", "titulo": "título do exame lido" }],
  "pendencias": ["pergunta aberta ou próximo passo combinado"]
}

Limites: no máximo ${MAX_LIST_ITEMS} itens por lista e cada item com até ${MAX_ITEM_LENGTH} caracteres. Use lista vazia quando não houver nada a registrar.`;

const asString = (value: unknown, max = MAX_ITEM_LENGTH): string | null => {
  if (typeof value !== 'string') return null;
  const flat = value.replace(/\s+/g, ' ').trim();
  if (!flat) return null;
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

const asStringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of value) {
    const text = asString(item);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
    if (result.length >= MAX_LIST_ITEMS) break;
  }

  return result;
};

const asReferenceList = (value: unknown): Array<{ id: string; nome: string }> => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: Array<{ id: string; nome: string }> = [];

  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const id = asString(record.id, 64);
    if (!id || seen.has(id)) continue;
    const label = asString(record.nome ?? record.titulo, 160);
    seen.add(id);
    result.push({ id, nome: label ?? id });
    if (result.length >= MAX_LIST_ITEMS) break;
  }

  return result;
};

/** Descarta qualquer coisa fora do formato esperado, em vez de confiar no modelo. */
const normalizeState = (value: unknown): CompactedState | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;

  return {
    resumo: asString(record.resumo, 600) ?? '',
    fatos: asStringList(record.fatos),
    decisoes: asStringList(record.decisoes),
    restricoes: asStringList(record.restricoes),
    pacientes: asReferenceList(record.pacientes),
    documentos: asReferenceList(record.documentos),
    pendencias: asStringList(record.pendencias),
  };
};

const renderTranscript = (rows: MessageRow[]): string =>
  rows
    .map((row) => `${row.role === 'user' ? 'PROFISSIONAL' : 'IA'}: ${row.content}`)
    .join('\n\n');

/**
 * Compacta a conversa quando a janela passa do limiar: dobra o trecho antigo no
 * estado estruturado e avança a marca de corte. Devolve `true` quando gravou.
 *
 * Nunca lança por falha de formato: uma resposta inesperada do modelo apenas
 * deixa a conversa sem compactar, e a próxima mensagem tenta de novo.
 */
export async function compactConversationIfNeeded(
  db: SupabaseClient,
  conversationId: string,
): Promise<boolean> {
  const { data: summaryRow } = await db
    .from('ai_conversation_summaries')
    .select('state, covers_up_to_message_id')
    .eq('conversation_id', conversationId)
    .maybeSingle();

  const previousState = (summaryRow?.state ?? null) as Record<string, unknown> | null;
  const cutoffId = (summaryRow?.covers_up_to_message_id ?? null) as string | null;

  let cutoffAt: string | null = null;
  if (cutoffId) {
    const { data: cutoffRow } = await db
      .from('ai_messages')
      .select('created_at')
      .eq('id', cutoffId)
      .maybeSingle();
    cutoffAt = (cutoffRow?.created_at ?? null) as string | null;
  }

  const countQuery = db
    .from('ai_messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', conversationId);

  const { count } = cutoffAt
    ? await countQuery.gt('created_at', cutoffAt)
    : await countQuery;

  const total = count ?? 0;
  const foldableTotal = total - KEEP_RECENT_MESSAGES;
  if (foldableTotal <= 0) return false;

  // Sem compactação a janela cresce sem limite, então dobramos em lotes: o corte
  // avança a cada rodada até sobrar apenas a janela recente.
  const batchSize = Math.min(foldableTotal, FOLD_BATCH);
  const mustScanForSize = total <= COMPACT_AFTER_MESSAGES;

  let query = db
    .from('ai_messages')
    .select('id, role, content, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .limit(mustScanForSize ? SCAN_LIMIT : batchSize);

  if (cutoffAt) {
    query = query.gt('created_at', cutoffAt);
  }

  const { data: rows } = await query;
  const window = (rows ?? []) as MessageRow[];

  if (mustScanForSize) {
    const totalChars = window.reduce((sum, row) => sum + row.content.length, 0);
    if (totalChars <= COMPACT_AFTER_CHARS) return false;
  }

  const foldable = window.slice(0, batchSize);
  if (foldable.length === 0) return false;

  const lastFolded = foldable[foldable.length - 1];

  const response = await requestChatCompletion(
    {
      model: readModels().compact,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: COMPACTION_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            'ESTADO ATUAL (pode estar vazio):',
            previousState ? JSON.stringify(previousState, null, 2) : '{}',
            '',
            'TRECHO NOVO DA CONVERSA:',
            renderTranscript(foldable),
          ].join('\n'),
        },
      ],
    },
    () => {},
  );

  const choices = response.choices as Array<Record<string, unknown>> | undefined;
  const content = ((choices?.[0]?.message ?? {}) as Record<string, unknown>).content;
  if (typeof content !== 'string' || !content.trim()) return false;

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return false;
  }

  const state = normalizeState(parsed);
  if (!state) return false;

  const { error } = await db
    .from('ai_conversation_summaries')
    .upsert(
      {
        conversation_id: conversationId,
        state,
        covers_up_to_message_id: lastFolded.id,
      },
      { onConflict: 'conversation_id' },
    );

  return !error;
}
