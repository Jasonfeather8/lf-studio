import jsPDF from 'jspdf';
import { supabase } from '@/integrations/supabase/client';
import type { EvolutionReport } from '../types';

const PAGE_WIDTH = 210;
const MARGIN = 16;
const CONTENT_WIDTH = 178;
const CONTENT_BOTTOM = 276;
const BRAND = '#0a5c4e';
const TEXT = '#171717';
const SECONDARY = '#737373';
const GRID = '#e5e5e5';
const BODY_LINE_HEIGHT = 4.6;

const setColor = (doc: jsPDF, color: string, type: 'text' | 'draw' | 'fill') => {
  const rgb = color.match(/[0-9a-f]{2}/gi)!.map((channel) => Number.parseInt(channel, 16));
  if (type === 'text') doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  if (type === 'draw') doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
  if (type === 'fill') doc.setFillColor(rgb[0], rgb[1], rgb[2]);
};

const formatDate = (value: string): string => {
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
};

const setFont = (doc: jsPDF, size: number, bold = false) => {
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  doc.setFontSize(size);
};

export async function fetchEvolutionReport(patientId: string): Promise<EvolutionReport> {
  const { data, error } = await supabase.functions.invoke('generate-evolution-report', {
    body: { patient_id: patientId },
  });

  if (error) {
    let message = 'Não foi possível gerar o laudo. Tente novamente.';
    const context = (error as { context?: Response }).context;
    if (context instanceof Response) {
      try {
        const responseBody = await context.json() as { error?: unknown };
        if (typeof responseBody.error === 'string' && responseBody.error) message = responseBody.error;
      } catch {
        // Mantém a mensagem padrão quando a resposta não contém JSON legível.
      }
    }
    throw new Error(message);
  }

  if (data == null) {
    throw new Error('Não foi possível gerar o laudo. Tente novamente.');
  }

  return data as EvolutionReport;
}

export function downloadEvolutionReportPdf(report: EvolutionReport): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = MARGIN;

  const ensureSpace = (height: number) => {
    if (y + height <= CONTENT_BOTTOM) return;
    doc.addPage();
    y = MARGIN;
  };

  const drawLines = (lines: string[], x: number, lineHeight = BODY_LINE_HEIGHT) => {
    for (const line of lines) {
      ensureSpace(lineHeight);
      setFont(doc, 9.5);
      setColor(doc, TEXT, 'text');
      doc.text(line, x, y);
      y += lineHeight;
    }
  };

  const drawParagraphSection = (title: string, text: string) => {
    setFont(doc, 9.5);
    const lines = doc.splitTextToSize(text, CONTENT_WIDTH) as string[];
    ensureSpace(7 + Math.min(lines.length, 1) * BODY_LINE_HEIGHT);
    setFont(doc, 10, true);
    setColor(doc, BRAND, 'text');
    doc.text(title, MARGIN, y);
    y += 6;
    drawLines(lines, MARGIN);
    y += 2;
  };

  const drawListSection = (title: string, items: string[]) => {
    setFont(doc, 9.5);
    const listLines = items.flatMap((item) => {
      const lines = doc.splitTextToSize(item, CONTENT_WIDTH - 5) as string[];
      return lines.map((line, index) => ({ line, first: index === 0 }));
    });
    ensureSpace(7 + Math.min(listLines.length, 1) * BODY_LINE_HEIGHT);
    setFont(doc, 10, true);
    setColor(doc, BRAND, 'text');
    doc.text(title, MARGIN, y);
    y += 6;

    for (const item of listLines) {
      ensureSpace(BODY_LINE_HEIGHT);
      setFont(doc, 9.5);
      setColor(doc, TEXT, 'text');
      doc.text(item.first ? `• ${item.line}` : `  ${item.line}`, MARGIN, y);
      y += BODY_LINE_HEIGHT;
    }
    y += 2;
  };

  const drawChart = (
    title: string,
    values: number[],
    maxValue: number,
    kind: 'bar' | 'line',
    formatValue: (value: number) => string,
  ) => {
    // 8mm entre o título e a área do gráfico: espaço para o rótulo de valor no topo da escala.
    const titleGap = 8;
    const plotHeight = 25;
    const axisGap = 4;
    const chartHeight = titleGap + plotHeight + axisGap;
    ensureSpace(6 + chartHeight);
    const chartTop = y;
    setFont(doc, 10, true);
    setColor(doc, BRAND, 'text');
    doc.text(title, MARGIN, chartTop);

    const plotX = MARGIN + 12;
    const plotY = chartTop + titleGap;
    const plotWidth = CONTENT_WIDTH - 15;
    const plotBottom = plotY + plotHeight;
    const ticks = kind === 'bar' && maxValue === 100 ? [0, 25, 50, 75, 100]
      : maxValue === 10 ? [0, 2, 4, 6, 8, 10]
      : [0, Math.ceil(maxValue / 3), Math.ceil((maxValue * 2) / 3), maxValue];

    setFont(doc, 6.5);
    setColor(doc, SECONDARY, 'text');
    setColor(doc, GRID, 'draw');
    for (const tick of [...new Set(ticks)]) {
      const tickY = plotBottom - (tick / maxValue) * plotHeight;
      doc.line(plotX, tickY, plotX + plotWidth, tickY);
      doc.text(String(tick), MARGIN, tickY + 1);
    }

    const slotWidth = plotWidth / values.length;
    const points = values.map((value, index) => ({
      x: plotX + slotWidth * (index + 0.5),
      y: plotBottom - (Math.min(maxValue, Math.max(0, value)) / maxValue) * plotHeight,
      value,
    }));

    setColor(doc, BRAND, 'draw');
    setColor(doc, BRAND, 'fill');
    if (kind === 'bar') {
      const barWidth = Math.min(10, slotWidth * 0.52);
      for (const point of points) {
        const barHeight = Math.max(0, plotBottom - point.y);
        if (barHeight > 0) doc.rect(point.x - barWidth / 2, point.y, barWidth, barHeight, 'F');
      }
    } else {
      doc.setLineWidth(0.8);
      for (let index = 1; index < points.length; index += 1) {
        doc.line(points[index - 1].x, points[index - 1].y, points[index].x, points[index].y);
      }
      for (const point of points) doc.circle(point.x, point.y, 1.1, 'F');
    }

    setFont(doc, 6.5);
    setColor(doc, TEXT, 'text');
    for (const point of points) {
      const label = formatValue(point.value);
      doc.text(label, point.x, point.value > 0 ? point.y - 1.2 : plotBottom - 1.5, { align: 'center' });
    }

    setFont(doc, 6.5);
    setColor(doc, SECONDARY, 'text');
    points.forEach((point, index) => {
      doc.text(report.semanas[index].rotulo, point.x, plotBottom + axisGap, { align: 'center' });
    });
    y = chartTop + chartHeight;
  };

  setFont(doc, 9, true);
  setColor(doc, BRAND, 'text');
  doc.text('LF STUDIO', MARGIN, y);
  y += 8;
  setFont(doc, 16, true);
  setColor(doc, TEXT, 'text');
  doc.text('LAUDO DE EVOLUÇÃO', MARGIN, y);
  y += 6;
  setFont(doc, 9);
  setColor(doc, SECONDARY, 'text');
  doc.text(`Últimas ${report.janela_semanas} semanas · ${formatDate(report.periodo.inicio)} a ${formatDate(report.periodo.fim)}`, MARGIN, y);
  y += 5;
  setColor(doc, BRAND, 'draw');
  doc.setLineWidth(0.4);
  doc.line(MARGIN, y, PAGE_WIDTH - MARGIN, y);
  y += 7;

  setFont(doc, 10, true);
  setColor(doc, BRAND, 'text');
  doc.text('Identificação', MARGIN, y);
  y += 5;

  const identificationRows: Array<Array<{ label: string; value: string }>> = [
    [
      { label: 'PACIENTE', value: report.paciente.nome || 'Não informado' },
      { label: 'PROFISSIONAL RESPONSÁVEL', value: report.profissional.nome || 'Não informado' },
    ],
  ];
  if (report.paciente.patologia_principal) {
    identificationRows.push([
      { label: 'PATOLOGIA PRINCIPAL', value: report.paciente.patologia_principal },
      { label: 'PERÍODO', value: `${formatDate(report.periodo.inicio)} a ${formatDate(report.periodo.fim)}` },
    ]);
  } else {
    identificationRows.push([
      { label: 'PERÍODO', value: `${formatDate(report.periodo.inicio)} a ${formatDate(report.periodo.fim)}` },
    ]);
  }
  const emittedAt = new Date(report.gerado_em);
  identificationRows.push([{
    label: 'EMITIDO EM',
    value: `${emittedAt.toLocaleDateString('pt-BR')} às ${emittedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
  }]);

  for (const row of identificationRows) {
    const fields = row.map((field, index) => {
      const x = MARGIN + index * (CONTENT_WIDTH / row.length);
      const width = CONTENT_WIDTH / row.length - 4;
      setFont(doc, 10);
      return { ...field, x, values: doc.splitTextToSize(field.value, width) as string[] };
    });
    const rowHeight = Math.max(14, 9 + Math.max(...fields.map((field) => field.values.length)) * 4.5);
    ensureSpace(rowHeight);
    for (const field of fields) {
      setFont(doc, 7.5, true);
      setColor(doc, SECONDARY, 'text');
      doc.text(field.label, field.x, y);
      setFont(doc, 10);
      setColor(doc, TEXT, 'text');
      doc.text(field.values, field.x, y + 4.5);
    }
    y += rowHeight;
  }
  y += 2;

  drawParagraphSection('Resumo', report.analise.resumo);
  drawListSection('Destaques', report.analise.destaques);
  drawChart('Adesão semanal (%)', report.semanas.map((week) => week.adesao), 100, 'bar', (value) => `${value}%`);
  drawChart('Esforço percebido (Borg)', report.semanas.map((week) => week.media_borg), 10, 'line', (value) => String(value));
  const maxPain = Math.max(1, ...report.semanas.map((week) => week.episodios_dor));
  drawChart('Episódios de dor por semana', report.semanas.map((week) => week.episodios_dor), maxPain, 'bar', (value) => String(value));
  drawListSection('Recomendações', report.analise.recomendacoes);
  drawParagraphSection('Conclusão', report.analise.conclusao);
  if (report.observacoes_dor.length > 0) {
    drawListSection('Observações de dor relatadas', report.observacoes_dor.map((observation) => `“${observation}”`));
  }

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    setColor(doc, GRID, 'draw');
    doc.setLineWidth(0.25);
    doc.line(MARGIN, 282, PAGE_WIDTH - MARGIN, 282);
    setFont(doc, 7.5);
    setColor(doc, SECONDARY, 'text');
    doc.text('Laudo gerado automaticamente a partir dos registros de execução do paciente.', MARGIN, 288);
    doc.text(`Página ${page} de ${pageCount}`, PAGE_WIDTH - MARGIN, 288, { align: 'right' });
  }

  const slug = (report.paciente.nome || 'paciente')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'paciente';
  doc.save(`laudo-evolucao-${slug}-${report.gerado_em.slice(0, 10)}.pdf`);
}
