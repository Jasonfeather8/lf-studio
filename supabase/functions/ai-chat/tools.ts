import type { AppRole, ToolAttachment, ToolContext, ToolOutcome } from './types.ts';

/** Rótulos amigáveis mostrados na tela enquanto a IA trabalha. */
export const TOOL_LABELS: Record<string, string> = {
  buscar_pacientes: 'Procurando o paciente na sua lista',
  consultar_exercicios: 'Consultando a base de exercícios',
  ler_paciente: 'Lendo a ficha do paciente',
  ler_historico_paciente: 'Lendo o histórico de execução',
  listar_exames: 'Listando os exames anexados',
  ler_documento_exame: 'Buscando o documento no prontuário',
  salvar_prescricao: 'Gravando a prescrição',
  editar_paciente: 'Atualizando o cadastro do paciente',
  cadastrar_paciente: 'Cadastrando o paciente',
  painel_administrativo: 'Consultando os dados da plataforma',
  salvar_exercicio_global: 'Gravando na biblioteca global',
  metricas_assinaturas: 'Consultando as métricas de assinaturas',
  inadimplentes: 'Verificando as cobranças em atraso',
  taxa_cancelamento_por_plano: 'Calculando o cancelamento por plano',
  clientes_em_risco: 'Analisando o risco de churn das clínicas',
  buscar_exercicios_por_patologia: 'Buscando exercícios para a patologia',
  cadastrar_exercicio_clinica: 'Cadastrando o exercício no acervo da clínica',
};

/** Ferramentas que gravam: as falhas delas viram um cartão de erro na tela. */
export const WRITE_TOOLS = new Set([
  'salvar_prescricao',
  'editar_paciente',
  'cadastrar_paciente',
  'salvar_exercicio_global',
  'cadastrar_exercicio_clinica',
]);

const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

const CLINIC_TOOLS = [
  'buscar_pacientes',
  'consultar_exercicios',
  'ler_paciente',
  'ler_historico_paciente',
  'listar_exames',
  'ler_documento_exame',
  'salvar_prescricao',
  'editar_paciente',
  'cadastrar_paciente',
  'buscar_exercicios_por_patologia',
  'cadastrar_exercicio_clinica',
];

const PLATFORM_TOOLS = [
  'painel_administrativo',
  'consultar_exercicios',
  'salvar_exercicio_global',
  'metricas_assinaturas',
  'inadimplentes',
  'taxa_cancelamento_por_plano',
  'clientes_em_risco',
];

const TOOL_NAMES_BY_ROLE: Record<AppRole, string[]> = {
  admin: CLINIC_TOOLS,
  super_admin: PLATFORM_TOOLS,
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asText = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const asInteger = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Math.trunc(Number(value));
  }
  return null;
};

const toRpcArgs = (mapping: Record<string, string>, source: Record<string, unknown>): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const [rpcName, argName] of Object.entries(mapping)) {
    const value = source[argName];
    if (value !== undefined) result[rpcName] = value;
  }
  return result;
};

const failure = (errorCode: string, errorMessage: string): ToolOutcome => ({
  payload: { ok: false, error_code: errorCode, error_message: errorMessage },
  errorCode,
  errorMessage,
});

const rpcError = (error: { message?: string } | null, fallback: string): ToolOutcome =>
  failure('RPC_FAILED', asText(error?.message) ?? fallback);

/** Chamada de leitura: o retorno da função já é o conteúdo entregue à IA. */
const callReadRpc = async (
  ctx: ToolContext,
  name: string,
  args: Record<string, unknown>,
  fallbackMessage: string,
): Promise<ToolOutcome> => {
  const { data, error } = await ctx.dbUser.rpc(name, args);
  if (error) return rpcError(error, fallbackMessage);
  return { payload: asRecord(data) };
};

/** Chamada de escrita: o retorno segue o contrato { ok, id, error_code, error_message }. */
const callWriteRpc = async (
  ctx: ToolContext,
  name: string,
  args: Record<string, unknown>,
  fallbackMessage: string,
): Promise<ToolOutcome> => {
  const { data, error } = await ctx.dbUser.rpc(name, args);
  if (error) {
    // O texto cru do banco fica no log; na tela vale a mensagem do contrato.
    console.error('[ai-chat] Falha ao gravar', { tool: name, message: error.message });
    return failure('RPC_FAILED', fallbackMessage);
  }

  const payload = asRecord(data);
  if (payload.ok === false) {
    const code = asText(payload.error_code) ?? 'UNKNOWN_ERROR';
    const message = asText(payload.error_message) ?? fallbackMessage;
    return { payload, errorCode: code, errorMessage: message };
  }

  return { payload };
};

const encodeBase64 = (bytes: Uint8Array): string => {
  const CHUNK = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK));
  }
  return btoa(binary);
};

const resolveMimeType = (path: string, reported: string | undefined): string => {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  const inferred = MIME_BY_EXTENSION[extension];
  if (inferred) return inferred;
  if (reported && reported !== 'application/octet-stream') return reported;
  return 'application/octet-stream';
};

const loadExamDocument = async (ctx: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> => {
  const examId = asText(args.exam_id);
  if (!examId) return failure('MISSING_EXAM_ID', 'Informe qual exame deve ser lido.');

  const { data, error } = await ctx.dbUser.rpc('ai_get_patient_exam_file', {
    p_exam_id: examId,
    p_expires_in: 3600,
  });

  if (error) return rpcError(error, 'Não foi possível localizar esse exame no prontuário.');

  const file = asRecord(data);
  const bucket = asText(file.bucket) ?? 'patient-exams';
  const storagePath = asText(file.storage_path);

  if (!storagePath) {
    return failure('EXAM_FILE_MISSING', 'Esse exame não tem arquivo anexado para leitura.');
  }

  const { data: blob, error: downloadError } = await ctx.dbAdmin.storage.from(bucket).download(storagePath);

  if (downloadError || !blob) {
    return failure('EXAM_DOWNLOAD_FAILED', 'O arquivo do exame não pôde ser aberto. Tente novamente.');
  }

  if (blob.size > MAX_DOCUMENT_BYTES) {
    return failure(
      'EXAM_TOO_LARGE',
      'O arquivo do exame é grande demais para ser lido pela IA. Abra-o diretamente na aba Exames do paciente.',
    );
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mimeType = resolveMimeType(storagePath, blob.type);
  const filename = storagePath.split('/').pop() ?? 'documento';

  const attachment: ToolAttachment = {
    filename,
    mimeType,
    base64: encodeBase64(bytes),
  };

  return {
    payload: {
      ok: true,
      exam_id: examId,
      arquivo: filename,
      tipo: mimeType,
      tamanho_bytes: blob.size,
      observacao: 'O documento foi anexado a esta conversa. Leia o conteúdo e explique ao usuário.',
    },
    attachment,
  };
};

const createPatient = async (ctx: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> => {
  const email = asText(args.email);
  const password = typeof args.password === 'string' ? args.password : '';
  const nomeCompleto = asText(args.nome_completo);

  if (!email) return failure('MISSING_EMAIL', 'Informe o e-mail de acesso do paciente.');
  if (password.length < 6) {
    return failure('INVALID_PASSWORD', 'A senha de acesso precisa ter pelo menos 6 caracteres.');
  }
  if (!nomeCompleto) return failure('MISSING_NOME', 'Informe o nome completo do paciente.');

  const { data: created, error: createError } = await ctx.dbUser.functions.invoke('create-user', {
    body: {
      email,
      password,
      nome_completo: nomeCompleto,
      documento_cpf: asText(args.documento_cpf) ?? '',
      telefone: asText(args.telefone) ?? '',
      role: 'client',
    },
  });

  const createdUser = asRecord(asRecord(created).user);
  const profileId = asText(createdUser.id);

  if (createError || !profileId) {
    let detail = 'Não foi possível criar o acesso do paciente.';
    const context = (createError as { context?: Response } | null)?.context;
    if (context) {
      try {
        const body = asRecord(await context.clone().json());
        detail = asText(body.error) ?? detail;
      } catch {
        // resposta sem corpo JSON: mantém a mensagem padrão
      }
    }
    return failure('USER_CREATE_FAILED', detail);
  }

  return callWriteRpc(
    ctx,
    'ai_create_patient',
    toRpcArgs(
      {
        p_profile_id: 'profile_id',
        p_patologia_principal: 'patologia_principal',
        p_observacoes_clinicas: 'observacoes_clinicas',
      },
      { ...args, profile_id: profileId },
    ),
    'O acesso foi criado, mas a ficha do paciente não pôde ser gravada.',
  );
};

export const buildToolDefinitions = (role: AppRole): Array<Record<string, unknown>> => {
  const definitions: Record<string, Array<Record<string, unknown>>> = {
    buscar_pacientes: [
      {
        name: 'buscar_pacientes',
        description:
          'Lista ou busca pacientes da clínica pelo nome ou CPF. Use sempre antes de ler dados de um paciente, para descobrir o identificador dele.',
        parameters: {
          type: 'object',
          properties: {
            busca: { type: 'string', description: 'Trecho do nome ou do CPF. Vazio lista os primeiros pacientes.' },
            limite: { type: 'integer', description: 'Quantidade máxima de resultados, de 1 a 50.' },
          },
        },
      },
    ],
    consultar_exercicios: [
      {
        name: 'consultar_exercicios',
        description:
          'Consulta a base de exercícios disponível: os da clínica e os da biblioteca global. Devolve o identificador, o nome, a descrição e as etiquetas de cada exercício.',
        parameters: {
          type: 'object',
          properties: {
            busca: { type: 'string', description: 'Trecho do nome ou da descrição do exercício.' },
            limite: { type: 'integer', description: 'Quantidade máxima de resultados, de 1 a 200.' },
          },
        },
      },
    ],
    buscar_exercicios_por_patologia: [
      {
        name: 'buscar_exercicios_por_patologia',
        description:
          'Busca exercícios compatíveis com uma patologia, uma lesão ou uma limitação. Procura pelas etiquetas de patologia do acervo da clínica e da biblioteca global, tolerando acentuação e variações de escrita, e informa quais exercícios têm vídeo.',
        parameters: {
          type: 'object',
          properties: {
            patologia: {
              type: 'string',
              description: 'Patologia, lesão ou limitação informada pelo profissional. Ex.: "hérnia de disco".',
            },
            limite: { type: 'integer', description: 'Quantidade máxima de resultados, de 1 a 100.' },
          },
          required: ['patologia'],
        },
      },
    ],
    cadastrar_exercicio_clinica: [
      {
        name: 'cadastrar_exercicio_clinica',
        description:
          'Cadastra um exercício novo no acervo da própria clínica, para reutilizar depois. Não grava na biblioteca global. Confirme os dados com o profissional antes de chamar.',
        parameters: {
          type: 'object',
          properties: {
            nome: { type: 'string', description: 'Nome do exercício. Obrigatório.' },
            descricao: { type: 'string', description: 'Execução, biomecânica e orientações do exercício.' },
            tags_aparelho: { type: 'array', items: { type: 'string' }, description: 'Etiquetas de aparelho.' },
            tags_patologia: { type: 'array', items: { type: 'string' }, description: 'Etiquetas de patologia.' },
            tags_objetivo: { type: 'array', items: { type: 'string' }, description: 'Etiquetas de objetivo.' },
            midia_url: { type: 'string', description: 'Endereço do vídeo do exercício, quando houver.' },
          },
          required: ['nome'],
        },
      },
    ],
    ler_paciente: [
      {
        name: 'ler_paciente',
        description:
          'Lê a ficha completa de um paciente: dados cadastrais, patologia, prescrições ativas com os exercícios, exames anexados e métricas de adesão e dor dos últimos 30 dias.',
        parameters: {
          type: 'object',
          properties: { patient_id: { type: 'string', description: 'Identificador do paciente.' } },
          required: ['patient_id'],
        },
      },
    ],
    ler_historico_paciente: [
      {
        name: 'ler_historico_paciente',
        description:
          'Lê o histórico de execução de um paciente em uma janela de semanas: sessões realizadas, esforço percebido (Borg) e dor relatada em cada registro.',
        parameters: {
          type: 'object',
          properties: {
            patient_id: { type: 'string', description: 'Identificador do paciente.' },
            semanas: { type: 'integer', description: 'Tamanho da janela em semanas, de 1 a 52. Padrão 8.' },
          },
          required: ['patient_id'],
        },
      },
    ],
    listar_exames: [
      {
        name: 'listar_exames',
        description: 'Lista os exames e documentos anexados ao prontuário de um paciente, com título, data e tipo.',
        parameters: {
          type: 'object',
          properties: { patient_id: { type: 'string', description: 'Identificador do paciente.' } },
          required: ['patient_id'],
        },
      },
    ],
    ler_documento_exame: [
      {
        name: 'ler_documento_exame',
        description:
          'Abre o arquivo de um exame (PDF ou imagem) e o entrega para leitura. Use depois de listar os exames para obter o identificador do exame.',
        parameters: {
          type: 'object',
          properties: { exam_id: { type: 'string', description: 'Identificador do exame.' } },
          required: ['exam_id'],
        },
      },
    ],
    salvar_prescricao: [
      {
        name: 'salvar_prescricao',
        description:
          'Cria uma nova prescrição ou atualiza uma existente, com a lista de exercícios. Ao atualizar, envie todos os exercícios que devem permanecer: os que ficarem de fora são removidos.',
        parameters: {
          type: 'object',
          properties: {
            patient_id: { type: 'string', description: 'Identificador do paciente.' },
            prescription_id: {
              type: 'string',
              description: 'Identificador da prescrição a ser editada. Omita para criar uma nova.',
            },
            titulo: { type: 'string', description: 'Título da prescrição. Obrigatório ao criar.' },
            data_inicio: { type: 'string', description: 'Data de início no formato AAAA-MM-DD.' },
            data_fim: { type: 'string', description: 'Data final no formato AAAA-MM-DD. Envie vazio para deixar em aberto.' },
            dias_semana: {
              type: 'array',
              items: { type: 'integer' },
              description: 'Dias da semana da prescrição: 0 = domingo, 6 = sábado.',
            },
            exercicios: {
              type: 'array',
              description: 'Lista ordenada dos exercícios da prescrição.',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string', description: 'Identificador do exercício dentro da prescrição, quando já existir.' },
                  exercise_id: { type: 'string', description: 'Identificador do exercício na base.' },
                  series: { type: 'integer', description: 'Número de séries. Padrão 3.' },
                  repeticoes: { type: 'integer', description: 'Número de repetições. Padrão 10.' },
                  tempo_descanso: { type: 'integer', description: 'Tempo de descanso em segundos. Padrão 60.' },
                  local_execucao: { type: 'string', description: 'Onde o exercício é feito, por exemplo "estúdio" ou "casa".' },
                  dias_semana: {
                    type: 'array',
                    items: { type: 'integer' },
                    description: 'Dias de execução deste exercício: 0 = domingo, 6 = sábado.',
                  },
                  ordem: { type: 'integer', description: 'Posição na sequência.' },
                },
                required: ['exercise_id'],
              },
            },
          },
          required: ['patient_id'],
        },
      },
    ],
    editar_paciente: [
      {
        name: 'editar_paciente',
        description:
          'Atualiza o cadastro de um paciente. Envie apenas os campos que devem mudar; os demais permanecem como estão.',
        parameters: {
          type: 'object',
          properties: {
            patient_id: { type: 'string', description: 'Identificador do paciente.' },
            patologia_principal: { type: 'string', description: 'Patologia principal.' },
            observacoes_clinicas: { type: 'string', description: 'Observações clínicas.' },
            status: { type: 'string', enum: ['ativo', 'inativo'], description: 'Situação do paciente.' },
            nome_completo: { type: 'string', description: 'Nome completo.' },
            telefone: { type: 'string', description: 'Telefone de contato.' },
            documento_cpf: { type: 'string', description: 'CPF.' },
          },
          required: ['patient_id'],
        },
      },
    ],
    cadastrar_paciente: [
      {
        name: 'cadastrar_paciente',
        description:
          'Cadastra um paciente novo, criando também o acesso dele ao aplicativo. Confirme os dados com o usuário antes de chamar esta ferramenta.',
        parameters: {
          type: 'object',
          properties: {
            nome_completo: { type: 'string', description: 'Nome completo do paciente.' },
            email: { type: 'string', description: 'E-mail que será usado como login.' },
            password: { type: 'string', description: 'Senha temporária com pelo menos 6 caracteres.' },
            documento_cpf: { type: 'string', description: 'CPF.' },
            telefone: { type: 'string', description: 'Telefone de contato.' },
            patologia_principal: { type: 'string', description: 'Patologia principal.' },
            observacoes_clinicas: { type: 'string', description: 'Observações clínicas.' },
          },
          required: ['nome_completo', 'email', 'password'],
        },
      },
    ],
    painel_administrativo: [
      {
        name: 'painel_administrativo',
        description:
          'Consulta a plataforma: clínicas cadastradas, plano e situação da assinatura, cancelamentos, vencimentos, acessos ao aplicativo e indicadores gerais.',
        parameters: {
          type: 'object',
          properties: {
            busca: { type: 'string', description: 'Trecho do nome ou e-mail da clínica.' },
            limite: { type: 'integer', description: 'Quantidade máxima de clínicas na listagem, de 1 a 200.' },
          },
        },
      },
    ],
    metricas_assinaturas: [
      {
        name: 'metricas_assinaturas',
        description:
          'Devolve KPIs de assinaturas do período (clientes, ativos, novos, cancelados, inadimplentes, taxa de cancelamento e receita recorrente) e a quebra por plano.',
        parameters: {
          type: 'object',
          properties: {
            periodo: {
              type: 'string',
              enum: ['mes', 'mes_anterior', '30d', '90d', 'ano', '12m'],
              default: 'mes',
              description: 'Período da consulta. Padrão mes.',
            },
            plano: { type: 'string', description: 'Código do plano para filtrar, quando desejado.' },
          },
        },
      },
    ],
    inadimplentes: [
      {
        name: 'inadimplentes',
        description:
          'Lista as clínicas com cobrança em aberto vencida há pelo menos N dias, com valor, dias de atraso e se a clínica continuou acessando o aplicativo depois do vencimento.',
        parameters: {
          type: 'object',
          properties: {
            dias: { type: 'integer', minimum: 1, default: 15, description: 'Mínimo de dias de atraso. Padrão 15.' },
          },
        },
      },
    ],
    taxa_cancelamento_por_plano: [
      {
        name: 'taxa_cancelamento_por_plano',
        description: 'Compara a taxa de cancelamento entre os planos.',
        parameters: {
          type: 'object',
          properties: {
            periodo: {
              type: 'string',
              enum: ['mes', 'mes_anterior', '30d', '90d', 'ano', '12m'],
              default: '12m',
              description: 'Período da comparação. Padrão 12m.',
            },
          },
        },
      },
    ],
    clientes_em_risco: [
      {
        name: 'clientes_em_risco',
        description:
          'Lista as clínicas com maior risco de churn, com pontuação de 0 a 100, faixa de risco, sinal principal e ação sugerida.',
        parameters: {
          type: 'object',
          properties: {
            dias: { type: 'integer', minimum: 1, default: 30, description: 'Janela de análise em dias. Padrão 30.' },
          },
        },
      },
    ],
    salvar_exercicio_global: [
      {
        name: 'salvar_exercicio_global',
        description:
          'Cria ou edita um exercício da biblioteca global, e opcionalmente o vídeo dele. Só aceita exercícios globais.',
        parameters: {
          type: 'object',
          properties: {
            exercise_id: { type: 'string', description: 'Identificador do exercício a editar. Omita para criar.' },
            nome: { type: 'string', description: 'Nome do exercício. Obrigatório ao criar.' },
            descricao: { type: 'string', description: 'Descrição detalhada do exercício.' },
            tags_aparelho: { type: 'array', items: { type: 'string' }, description: 'Etiquetas de aparelho.' },
            tags_patologia: { type: 'array', items: { type: 'string' }, description: 'Etiquetas de patologia.' },
            tags_objetivo: { type: 'array', items: { type: 'string' }, description: 'Etiquetas de objetivo.' },
            status: { type: 'string', enum: ['ativo', 'inativo'], description: 'Situação do exercício.' },
            midia_url: { type: 'string', description: 'Endereço da mídia do exercício.' },
            video: {
              type: 'object',
              description: 'Dados do vídeo, quando houver.',
              properties: {
                bunny_video_id: { type: 'string' },
                bunny_library_id: { type: 'string' },
                bunny_status: { type: 'integer' },
                bunny_status_label: {
                  type: 'string',
                  enum: ['Enviando', 'Processando', 'Concluído', 'Erro', 'Indisponível'],
                  description: 'Situação do vídeo. Padrão: Enviando.',
                },
                thumbnail_url: { type: 'string' },
              },
              required: ['bunny_video_id', 'bunny_library_id'],
            },
          },
        },
      },
    ],
  };

  const names = TOOL_NAMES_BY_ROLE[role] ?? [];

  return names.flatMap((name) =>
    (definitions[name] ?? []).map((definition) => ({ type: 'function', function: definition })),
  );
};

export const executeTool = async (
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolOutcome> => {
  switch (name) {
    case 'buscar_pacientes':
      return callReadRpc(
        ctx,
        'ai_search_patients',
        toRpcArgs({ p_search: 'busca', p_limit: 'limite' }, args),
        'Não foi possível consultar a lista de pacientes.',
      );

    case 'consultar_exercicios':
      return callReadRpc(
        ctx,
        'ai_get_exercises',
        toRpcArgs({ p_search: 'busca', p_limit: 'limite' }, args),
        'Não foi possível consultar a base de exercícios.',
      );

    case 'buscar_exercicios_por_patologia': {
      const patologia = asText(args.patologia);
      if (!patologia) {
        return failure('MISSING_PATOLOGIA', 'Informe a patologia ou a limitação que deve ser buscada.');
      }
      return callReadRpc(
        ctx,
        'ai_get_exercises_by_pathology',
        toRpcArgs({ p_patologia: 'patologia', p_limit: 'limite' }, { ...args, patologia }),
        'Não foi possível buscar exercícios para essa patologia.',
      );
    }

    case 'cadastrar_exercicio_clinica':
      return callWriteRpc(
        ctx,
        'ai_create_clinic_exercise',
        toRpcArgs(
          {
            p_nome: 'nome',
            p_descricao: 'descricao',
            p_tags_aparelho: 'tags_aparelho',
            p_tags_patologia: 'tags_patologia',
            p_tags_objetivo: 'tags_objetivo',
            p_midia_url: 'midia_url',
          },
          args,
        ),
        'Não foi possível cadastrar o exercício no acervo da clínica.',
      );

    case 'ler_paciente': {
      const patientId = asText(args.patient_id);
      if (!patientId) return failure('MISSING_PATIENT_ID', 'Informe qual paciente deve ser lido.');
      return callReadRpc(
        ctx,
        'ai_get_patient_overview',
        { p_patient_id: patientId },
        'Não foi possível ler a ficha desse paciente.',
      );
    }

    case 'ler_historico_paciente': {
      const patientId = asText(args.patient_id);
      if (!patientId) return failure('MISSING_PATIENT_ID', 'Informe qual paciente deve ser analisado.');
      const weeks = asInteger(args.semanas);
      return callReadRpc(
        ctx,
        'ai_get_patient_history',
        toRpcArgs({ p_patient_id: 'patient_id', p_weeks: 'semanas' }, { patient_id: patientId, semanas: weeks ?? undefined }),
        'Não foi possível ler o histórico desse paciente.',
      );
    }

    case 'listar_exames': {
      const patientId = asText(args.patient_id);
      if (!patientId) return failure('MISSING_PATIENT_ID', 'Informe qual paciente deve ser consultado.');
      return callReadRpc(
        ctx,
        'ai_list_patient_exams',
        { p_patient_id: patientId },
        'Não foi possível listar os exames desse paciente.',
      );
    }

    case 'ler_documento_exame':
      return loadExamDocument(ctx, args);

    case 'salvar_prescricao':
      return callWriteRpc(
        ctx,
        'ai_upsert_prescription',
        toRpcArgs(
          {
            p_patient_id: 'patient_id',
            p_titulo: 'titulo',
            p_exercicios: 'exercicios',
            p_data_inicio: 'data_inicio',
            p_data_fim: 'data_fim',
            p_dias_semana: 'dias_semana',
            p_prescription_id: 'prescription_id',
          },
          args,
        ),
        'Não foi possível gravar a prescrição.',
      );

    case 'editar_paciente':
      return callWriteRpc(
        ctx,
        'ai_update_patient',
        toRpcArgs(
          {
            p_patient_id: 'patient_id',
            p_patologia_principal: 'patologia_principal',
            p_observacoes_clinicas: 'observacoes_clinicas',
            p_status: 'status',
            p_nome_completo: 'nome_completo',
            p_telefone: 'telefone',
            p_documento_cpf: 'documento_cpf',
          },
          args,
        ),
        'Não foi possível atualizar o cadastro do paciente.',
      );

    case 'cadastrar_paciente':
      return createPatient(ctx, args);

    case 'painel_administrativo':
      return callReadRpc(
        ctx,
        'ai_admin_overview',
        toRpcArgs({ p_search: 'busca', p_limit: 'limite' }, args),
        'Não foi possível consultar os dados da plataforma.',
      );

    case 'metricas_assinaturas':
      return callReadRpc(
        ctx,
        'ai_platform_subscription_metrics',
        toRpcArgs({ p_periodo: 'periodo', p_plano: 'plano' }, args),
        'Não foi possível consultar as métricas de assinaturas.',
      );

    case 'inadimplentes':
      return callReadRpc(
        ctx,
        'ai_platform_delinquents',
        toRpcArgs({ p_dias: 'dias' }, args),
        'Não foi possível consultar as cobranças em atraso.',
      );

    case 'taxa_cancelamento_por_plano':
      return callReadRpc(
        ctx,
        'ai_platform_churn_by_plan',
        toRpcArgs({ p_periodo: 'periodo' }, args),
        'Não foi possível calcular o cancelamento por plano.',
      );

    case 'clientes_em_risco': {
      const dias = asInteger(args.dias) ?? 30;
      const { data, error } = await ctx.dbUser.rpc('ai_churn_scores', { p_dias: dias });
      if (error) return rpcError(error, 'Não foi possível calcular o risco de churn das clínicas.');
      const clientes = Array.isArray(data) ? data : [];
      const ordenados = [...clientes].sort((left, right) => {
        const leftScore = typeof asRecord(left).score === 'number' ? asRecord(left).score as number : 0;
        const rightScore = typeof asRecord(right).score === 'number' ? asRecord(right).score as number : 0;
        return rightScore - leftScore;
      });
      return {
        payload: {
          ok: true,
          janela_dias: dias,
          total: clientes.length,
          clientes: ordenados.slice(0, 20),
        },
      };
    }

    case 'salvar_exercicio_global':
      return callWriteRpc(
        ctx,
        'ai_upsert_exercise',
        toRpcArgs(
          {
            p_exercise_id: 'exercise_id',
            p_nome: 'nome',
            p_descricao: 'descricao',
            p_tags_aparelho: 'tags_aparelho',
            p_tags_patologia: 'tags_patologia',
            p_tags_objetivo: 'tags_objetivo',
            p_status: 'status',
            p_midia_url: 'midia_url',
            p_video: 'video',
          },
          args,
        ),
        'Não foi possível gravar o exercício na biblioteca global.',
      );

    default:
      return failure('UNKNOWN_TOOL', 'Essa habilidade não está disponível.');
  }
};
