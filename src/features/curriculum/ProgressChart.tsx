import { axisTicks, type MonthPoint } from './progressSeries';

const W = 320;
const H = 150;
const PAD = { left: 28, right: 14, top: 16, bottom: 22 };

/**
 * 累計の折れ線グラフ（横軸：年度の12か月、縦軸：完了・取得数。下端0・上端 max）。ライブラリは使わず SVG で描く。
 * 左端は年度初めの値（start）、各月の点はその月末の値で、月の数字は月末の点の下に出す。
 */
export function ProgressChart(props: {
  title: string;
  note?: string;
  start: number | null;
  points: MonthPoint[];
  max: number;
  unit: string;
}) {
  const ticks = axisTicks(props.max);
  const yTop = ticks.at(-1) ?? 1;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (pos: number) => PAD.left + (plotW * pos) / props.points.length;
  const y = (v: number) => PAD.top + plotH * (1 - v / yTop);

  // 位置 0 が年度初め、位置 k（1〜12）が k 番目の月の月末
  const series = [{ pos: 0, count: props.start }, ...props.points.map((p, i) => ({ pos: i + 1, count: p.count }))];
  const drawn = series.filter((p): p is { pos: number; count: number } => p.count !== null);
  const last = drawn.at(-1);
  const monthly = props.points.filter((p) => p.count !== null);

  return (
    <figure className="rounded-2xl border border-gray-200 bg-white p-2">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-2 px-1 text-sm">
        <span className="font-bold">{props.title}</span>
        {props.note && <span className="text-xs text-gray-600">{props.note}</span>}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-1 w-full"
        role="img"
        aria-label={`${props.title}：${[
          props.start !== null ? `年度初め ${props.start}${props.unit}` : '',
          ...monthly.map((p) => `${p.month}月末 ${p.count}${props.unit}`),
        ]
          .filter(Boolean)
          .join('、') || '記録なし'}`}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="stroke-gray-200" strokeWidth={1} />
            <text x={PAD.left - 4} y={y(t)} dy="0.35em" textAnchor="end" className="fill-gray-500 text-[11px]">
              {t}
            </text>
          </g>
        ))}
        {props.points.map((p, i) => (
          <text key={i} x={x(i + 1)} y={H - 6} textAnchor="middle" className="fill-gray-500 text-[11px]">
            {p.month}
          </text>
        ))}
        {drawn.length > 1 && (
          <polyline
            points={drawn.map((p) => `${x(p.pos)},${y(p.count)}`).join(' ')}
            fill="none"
            className="stroke-brand-600"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}
        {drawn.map((p) => (
          <circle key={p.pos} cx={x(p.pos)} cy={y(p.count)} r={2.5} className="fill-brand-600" />
        ))}
        {last && (
          <text
            x={x(last.pos)}
            y={y(last.count) - 6}
            textAnchor={last.pos === props.points.length ? 'end' : last.pos === 0 ? 'start' : 'middle'}
            className="fill-brand-800 text-[12px] font-bold"
          >
            {last.count}
          </text>
        )}
      </svg>
    </figure>
  );
}
