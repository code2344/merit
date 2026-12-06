import { fmtDate } from '@/lib/api';
import type { MarkPoint } from '@/lib/analysis';
export default function MarkChart({ points, moving = 1 }: { points: MarkPoint[]; moving?: number }) {
  if (!points.length) return <div className="chart-empty">No numeric marks in this selection.</div>;
  const width = 800, height = 260, left = 42, right = 14, top = 16, bottom = 38;
  const times = points.map(point => new Date(point.date).getTime());
  const min = Math.min(...times), max = Math.max(...times);
  const x = (time: number, index: number) => min === max ? left + (width - left - right) * (points.length === 1 ? .5 : index / (points.length - 1)) : left + (time - min) / (max - min) * (width - left - right);
  const y = (value: number) => top + (100 - Math.max(0, Math.min(100, value))) / 100 * (height - top - bottom);
  const values = points.map((_, index) => points.slice(Math.max(0, index - moving + 1), index + 1).reduce((sum, row) => sum + row.percentage, 0) / Math.min(moving, index + 1));
  const path = values.map((value, index) => `${index ? 'L' : 'M'} ${x(times[index]!, index).toFixed(1)} ${y(value).toFixed(1)}`).join(' ');
  return <div className="chart-wrap"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Marks over time for ${points.length} results`} preserveAspectRatio="xMidYMid meet">
    {[0, 25, 50, 75, 100].map(value => <g key={value}><line x1={left} x2={width-right} y1={y(value)} y2={y(value)} stroke="var(--border)" strokeWidth="1" /><text x={left-9} y={y(value)+4} textAnchor="end" fill="var(--muted-foreground)" fontSize="11">{value}</text></g>)}
    {points.length > 1 && <><text x={left} y={height-8} fill="var(--muted-foreground)" fontSize="11">{fmtDate(points[0]!.date)}</text><text x={width-right} y={height-8} textAnchor="end" fill="var(--muted-foreground)" fontSize="11">{fmtDate(points.at(-1)!.date)}</text></>}
    <path d={path} fill="none" stroke="var(--chart-1)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    {points.map((point, index) => <circle key={point.result.id} cx={x(times[index]!, index)} cy={y(values[index]!)} r="5" fill="var(--chart-1)" stroke="var(--background)" strokeWidth="2"><title>{point.assessment.title}: {point.percentage.toFixed(1)}% · {fmtDate(point.date)}</title></circle>)}
  </svg></div>;
}
