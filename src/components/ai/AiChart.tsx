import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { parseChartSpec } from '../../utils/aiChart';

/** Paleta fixa para funcionar igual nos temas claro e escuro. */
const PALETTE = ['#0a5c4e', '#59c3b0', '#fbbf24', '#0ea5e9', '#8b5cf6', '#ba1a1a', '#84cc16', '#64748b'];

const TOOLTIP_STYLE = {
  borderRadius: '12px',
  border: 'none',
  boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
  fontSize: '11px',
  fontWeight: 'bold',
};

const formatValue = (value: number, unidade?: string): string => {
  const formatted = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);
  return unidade ? `${formatted} ${unidade}` : formatted;
};

const withUnit = (label: string | undefined, unidade: string | undefined): string | undefined => {
  if (!label) return undefined;
  return unidade ? `${label} (${unidade})` : label;
};

export default function AiChart({ raw }: { raw: string }) {
  const spec = useMemo(() => parseChartSpec(raw), [raw]);

  // Conteúdo fora do contrato (ou JSON ainda incompleto): mostra o original.
  if (!spec) {
    return (
      <pre className="max-w-full overflow-x-auto rounded-xl bg-surface-container-low p-3 text-[11px] leading-relaxed dark:bg-neutral-900/70">
        <code>{raw.trim()}</code>
      </pre>
    );
  }

  const data = spec.dados.map((point) => ({ name: point.rotulo, value: point.valor }));
  const isPie = spec.tipo === 'rosca' || spec.tipo === 'pizza';
  const isHorizontal = spec.tipo === 'barras_horizontais';

  // A largura mínima garante espaço por categoria; quando ela passa da largura
  // do chat, a rolagem horizontal aparece.
  const minWidth = isPie ? 280 : isHorizontal ? 360 : Math.max(320, data.length * 64);
  const height = isPie ? 240 : isHorizontal ? Math.max(200, data.length * 32 + 70) : 260;

  return (
    <figure className="my-1 w-full min-w-0">
      {spec.titulo && (
        <figcaption className="mb-2 text-xs font-bold text-on-surface dark:text-white">
          {spec.titulo}
        </figcaption>
      )}

      <div className="max-w-full overflow-x-auto">
        <div style={{ minWidth: `${minWidth}px`, height }}>
          <ResponsiveContainer width="100%" height="100%">
            {isPie ? (
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={spec.tipo === 'rosca' ? 55 : 0}
                  outerRadius={90}
                  paddingAngle={spec.tipo === 'rosca' ? 2 : 0}
                  stroke="none"
                >
                  {data.map((entry, index) => (
                    <Cell key={entry.name} fill={PALETTE[index % PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: unknown) => formatValue(Number(value), spec.unidade)}
                />
              </PieChart>
            ) : spec.tipo === 'linha' ? (
              <LineChart
                data={data}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.1} horizontal vertical={false} />
                <XAxis
                  dataKey="name"
                  fontSize={10}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  height={spec.eixo_x ? 42 : 28}
                  label={
                    spec.eixo_x
                      ? {
                          value: withUnit(spec.eixo_x, spec.unidade),
                          position: 'insideBottom',
                          offset: -2,
                          fontSize: 10,
                        }
                      : undefined
                  }
                />
                <YAxis
                  fontSize={10}
                  axisLine={false}
                  tickLine={false}
                  width={spec.eixo_y ? 62 : 42}
                  label={
                    spec.eixo_y
                      ? {
                          value: withUnit(spec.eixo_y, spec.unidade),
                          angle: -90,
                          position: 'insideLeft',
                          fontSize: 10,
                          style: { textAnchor: 'middle' },
                        }
                      : undefined
                  }
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: unknown) => formatValue(Number(value), spec.unidade)}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={PALETTE[0]}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            ) : (
              <BarChart
                data={data}
                layout={isHorizontal ? 'vertical' : 'horizontal'}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  strokeOpacity={0.1}
                  vertical={isHorizontal}
                  horizontal={!isHorizontal}
                />

                {isHorizontal ? (
                  <>
                    <XAxis
                      type="number"
                      fontSize={10}
                      axisLine={false}
                      tickLine={false}
                      height={spec.eixo_x ? 42 : 28}
                      label={
                        spec.eixo_x
                          ? {
                              value: withUnit(spec.eixo_x, spec.unidade),
                              position: 'insideBottom',
                              offset: -2,
                              fontSize: 10,
                            }
                          : undefined
                      }
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      fontSize={10}
                      axisLine={false}
                      tickLine={false}
                      width={spec.eixo_y ? 116 : 96}
                      label={
                        spec.eixo_y
                          ? { value: spec.eixo_y, position: 'insideTopLeft', fontSize: 10, offset: 8 }
                          : undefined
                      }
                    />
                  </>
                ) : (
                  <>
                    <XAxis
                      dataKey="name"
                      fontSize={10}
                      axisLine={false}
                      tickLine={false}
                      interval={0}
                      height={spec.eixo_x ? 42 : 28}
                      label={
                        spec.eixo_x
                          ? {
                              value: withUnit(spec.eixo_x, spec.unidade),
                              position: 'insideBottom',
                              offset: -2,
                              fontSize: 10,
                            }
                          : undefined
                      }
                    />
                    <YAxis
                      fontSize={10}
                      axisLine={false}
                      tickLine={false}
                      width={spec.eixo_y ? 62 : 42}
                      label={
                        spec.eixo_y
                          ? {
                              value: withUnit(spec.eixo_y, spec.unidade),
                              angle: -90,
                              position: 'insideLeft',
                              fontSize: 10,
                              style: { textAnchor: 'middle' },
                            }
                          : undefined
                      }
                    />
                  </>
                )}

                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  cursor={{ fill: 'transparent' }}
                  formatter={(value: unknown) => formatValue(Number(value), spec.unidade)}
                />
                <Bar
                  dataKey="value"
                  fill={PALETTE[0]}
                  radius={isHorizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
                  barSize={isHorizontal ? 18 : 28}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>

      {isPie && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
          {data.map((entry, index) => (
            <li key={entry.name} className="flex min-w-0 items-center gap-1.5 text-[10px]">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: PALETTE[index % PALETTE.length] }}
              />
              <span className="max-w-[10rem] truncate font-semibold text-on-surface-variant dark:text-neutral-300">
                {entry.name}
              </span>
              <span className="font-bold text-on-surface dark:text-white">
                {formatValue(entry.value, spec.unidade)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
