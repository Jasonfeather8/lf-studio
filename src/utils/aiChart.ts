import { AiChartSpec, AiChartType } from '../types';

/** Linguagem do bloco de código que carrega o gráfico. */
const CHART_LANGUAGE = 'grafico';

const CHART_TYPES: AiChartType[] = ['rosca', 'pizza', 'barras_verticais', 'barras_horizontais', 'linha'];

const OPENING_FENCE = /^\s*```(\S*)\s*$/;
const CLOSING_FENCE = /^\s*```\s*$/;

export interface AiMessageSegment {
  type: 'text' | 'chart';
  value: string;
}

const toNumber = (value: unknown): number => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim().length > 0) return Number(value);
  return Number.NaN;
};

const toText = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;

/**
 * Separa o texto da resposta dos blocos `grafico`. Todo o resto — inclusive
 * blocos de código de outras linguagens — é devolvido intacto para o markdown.
 */
export const splitChartBlocks = (content: string): AiMessageSegment[] => {
  const lines = content.split('\n');
  const segments: AiMessageSegment[] = [];
  let text: string[] = [];

  const flushText = () => {
    if (text.length === 0) return;
    const value = text.join('\n');
    if (value.trim().length > 0) segments.push({ type: 'text', value });
    text = [];
  };

  let index = 0;
  while (index < lines.length) {
    const opening = OPENING_FENCE.exec(lines[index]);

    if (!opening) {
      text.push(lines[index]);
      index += 1;
      continue;
    }

    let end = index + 1;
    while (end < lines.length && !CLOSING_FENCE.test(lines[end])) end += 1;
    const isClosed = end < lines.length;

    if (opening[1].toLowerCase() === CHART_LANGUAGE) {
      flushText();
      // Bloco ainda aberto durante a resposta em tempo real: o gráfico aparece
      // assim que o JSON fecha.
      segments.push({ type: 'chart', value: lines.slice(index + 1, end).join('\n') });
      index = isClosed ? end + 1 : lines.length;
      continue;
    }

    text.push(...lines.slice(index, isClosed ? end + 1 : lines.length));
    index = isClosed ? end + 1 : lines.length;
  }

  flushText();
  return segments;
};

/**
 * Valida o JSON do bloco `grafico`. Devolve `null` quando o conteúdo não
 * respeita o contrato, para a tela mostrar o texto original em vez de quebrar.
 */
export const parseChartSpec = (raw: string): AiChartSpec | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim());
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;

  const source = parsed as Record<string, unknown>;
  const tipo = typeof source.tipo === 'string' ? (source.tipo as AiChartType) : null;
  if (!tipo || !CHART_TYPES.includes(tipo)) return null;
  if (!Array.isArray(source.dados)) return null;

  const dados = source.dados
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({ rotulo: toText(item.rotulo) ?? '', valor: toNumber(item.valor) }))
    .filter((point) => point.rotulo.length > 0 && Number.isFinite(point.valor));

  if (dados.length === 0) return null;

  return {
    tipo,
    titulo: toText(source.titulo),
    eixo_x: toText(source.eixo_x),
    eixo_y: toText(source.eixo_y),
    unidade: toText(source.unidade),
    dados,
  };
};
