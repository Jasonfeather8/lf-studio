import { PatientExam } from '../types';
import { supabase } from '@/integrations/supabase/client';

const BUCKET = 'patient-exams';
// O bucket é privado: geramos links assinados temporários para visualização.
const SIGNED_URL_TTL_SECONDS = 60 * 60;

/**
 * Normaliza o valor guardado em `arquivo_url` para o caminho interno do bucket.
 * Aceita tanto o caminho (`<patientId>/<arquivo>`) quanto URLs públicas antigas.
 */
const toStoragePath = (value: string): string => {
  if (!value) return '';

  if (value.startsWith('http')) {
    const marker = `/${BUCKET}/`;
    const index = value.indexOf(marker);
    if (index === -1) return '';
    return decodeURIComponent(value.slice(index + marker.length).split('?')[0]);
  }

  return decodeURIComponent(value.split('?')[0]);
};

export const examService = {
  getAll: async (patientId?: string, page = 1, pageSize = 20): Promise<{ data: PatientExam[], total: number }> => {
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabase
      .from('patient_exams')
      .select('*', { count: 'exact' })
      .order('data_upload', { ascending: false })
      .range(from, to);

    if (patientId) {
      query = query.eq('patient_id', patientId);
    }

    const { data, error, count } = await query;

    if (error) throw error;
    return { data: data as PatientExam[], total: count || 0 };
  },

  getByPatientId: async (patientId: string): Promise<PatientExam[]> => {
    const { data, error } = await supabase
      .from('patient_exams')
      .select('*')
      .eq('patient_id', patientId)
      .order('data_upload', { ascending: false });
    if (error) throw error;
    return data as PatientExam[];
  },

  uploadFile: async (file: File, patientId: string): Promise<string> => {
    const cleanFileName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
    const path = `${patientId}/${Date.now()}_${cleanFileName}`;

    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, file, {
        cacheControl: '3600',
        upsert: true
      });

    if (error) throw error;

    // Guardamos o caminho do objeto; o acesso é feito por URL assinada.
    return path;
  },

  /** Gera uma URL assinada temporária para o arquivo do exame. */
  getSignedUrl: async (arquivoUrl: string, expiresIn = SIGNED_URL_TTL_SECONDS): Promise<string> => {
    const path = toStoragePath(arquivoUrl);
    if (!path) return '';

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, expiresIn);

    if (error || !data?.signedUrl) {
      throw error ?? new Error('Não foi possível gerar o link do arquivo.');
    }

    return data.signedUrl;
  },

  /** Abre o arquivo do exame em uma nova aba usando URL assinada. */
  openFile: async (arquivoUrl: string): Promise<void> => {
    const url = await examService.getSignedUrl(arquivoUrl);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  },

  create: async (exam: Omit<PatientExam, 'id' | 'data_upload' | 'status_sincronizacao'>): Promise<PatientExam> => {
    const { data, error } = await supabase
      .from('patient_exams')
      .insert(exam)
      .select()
      .single();
    if (error) throw error;
    return data as PatientExam;
  },

  update: async (id: string, updates: Partial<PatientExam>): Promise<PatientExam> => {
    const { data, error } = await supabase
      .from('patient_exams')
      .update(updates)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data as PatientExam;
  },

  delete: async (id: string, fileUrl?: string): Promise<boolean> => {
    // Tenta remover o arquivo do bucket privado
    const path = fileUrl ? toStoragePath(fileUrl) : '';
    if (path) {
      try {
        await supabase.storage.from(BUCKET).remove([path]);
      } catch (e) {
        console.warn('Falha ao remover arquivo do bucket:', e);
      }
    }

    const { error } = await supabase
      .from('patient_exams')
      .delete()
      .eq('id', id);
    if (error) throw error;
    return true;
  }
};
