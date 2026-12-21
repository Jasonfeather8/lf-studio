/**
 * Catálogo de etiquetas (tags) dos exercícios.
 *
 * Os filtros do sistema comparam as tags por igualdade exata (operador `@>` do
 * Postgres). Por isso os valores ficam centralizados aqui: o cadastro e os
 * filtros precisam oferecer exatamente os mesmos textos para que a busca
 * encontre os exercícios.
 *
 * As listas trazem tanto os itens previstos no escopo do LF Studio quanto os
 * valores que já aparecem nos dados existentes.
 */

/** Aparelhos / equipamentos disponíveis no estúdio. */
export const APARELHOS: string[] = [
  'Reformer',
  'Cadillac',
  'Solo',
  'Chair',
  'Ladder Barrel',
  'Step Barrel',
  'Bola Suíça',
  'Elástico',
  'Mini-band',
  'Caneleira',
  'Colchonete',
  'Nenhum (Livre)',
];

/** Patologias / limitações clínicas. */
export const PATOLOGIAS: string[] = [
  'Hérnia de disco',
  'Escoliose',
  'Pós-operatório de joelho',
  'Lombalgia',
  'Coluna',
  'Ombro',
  'Manguito rotador',
  'Joelho',
  'Tornozelo',
  'Mão/Pulso',
  'Funcional',
];

/** Objetivos do tratamento. */
export const OBJETIVOS: string[] = [
  'Fortalecimento de core',
  'Fortalecimento',
  'Flexibilidade',
  'Mobilidade',
  'Reabilitação cardiovascular',
  'Estabilização',
  'Alongamento',
];

/**
 * Combina o catálogo padrão com tags que já existem nos dados (personalizadas),
 * removendo duplicatas — a comparação ignora maiúsculas/minúsculas.
 *
 * As opções do catálogo vêm primeiro; as tags personalizadas são anexadas no
 * fim, preservando o texto exato como está salvo (importante para o filtro).
 */
export function mergeWithCustom(options: string[], current: string[] = []): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const tag of [...options, ...current]) {
    const value = tag?.trim();
    if (!value) continue;

    const key = value.toLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    merged.push(value);
  }

  return merged;
}
