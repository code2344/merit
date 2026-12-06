import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import MarkChart from '@/components/mark-chart';
import { Empty, Notice, PageHead } from '@/components/page-parts';
import { fmtDate, fmtPercent } from '@/lib/api';
import { mean, useMarks } from '@/lib/analysis';
import { useWorkspace } from '@/lib/workspace';
export default function Analysis() {
  const { courses, assessments, loading, error } = useWorkspace();
  const { points, busy, error: marksError } = useMarks(assessments, courses, loading);
  const [course, setCourse] = useState(''); const [year, setYear] = useState(''); const [moving, setMoving] = useState('1');
  const years = [...new Set(courses.map(item => item.academic_year))].sort((a,b) => b-a);
  const filtered = useMemo(() => points.filter(item => (!course || item.course.id === course) && (!year || item.course.academic_year === Number(year))), [points, course, year]);
  const average = mean(filtered.map(item => item.percentage));
  const firstHalf = filtered.slice(0, Math.floor(filtered.length / 2)); const secondHalf = filtered.slice(Math.floor(filtered.length / 2));
  const change = filtered.length >= 4 ? (mean(secondHalf.map(item => item.percentage)) ?? 0) - (mean(firstHalf.map(item => item.percentage)) ?? 0) : null;
  const byCourse = courses.map(item => ({ course: item, marks: filtered.filter(point => point.course.id === item.id) })).filter(item => item.marks.length).sort((a,b) => (mean(b.marks.map(point => point.percentage)) ?? 0) - (mean(a.marks.map(point => point.percentage)) ?? 0));
  const bands = [0,20,40,60,80].map(start => ({ start, count: filtered.filter(item => item.percentage >= start && (start === 80 ? item.percentage <= 100 : item.percentage < start + 20)).length }));
  return <div className="page-stack"><PageHead title="Analysis" description="Explore how your marks change across time and classes." />
    {error && <Notice message={error} />}{marksError && <Notice message={marksError} />}
    <div className="toolbar filters"><label className="compact-label">Class<select value={course} onChange={event => setCourse(event.target.value)}><option value="">All classes</option>{courses.map(item => <option value={item.id} key={item.id}>{item.name} · {item.academic_year}</option>)}</select></label><label className="compact-label">Year<select value={year} onChange={event => setYear(event.target.value)}><option value="">All years</option>{years.map(item => <option key={item} value={item}>{item}</option>)}</select></label><label className="compact-label">Trend<select value={moving} onChange={event => setMoving(event.target.value)}><option value="1">Each result</option><option value="3">Last 3 average</option><option value="5">Last 5 average</option></select></label></div>
    {loading || busy ? <p className="muted">Calculating marks…</p> : filtered.length ? <>
      <div className="analysis-summary"><div><span>Average</span><strong>{fmtPercent(average)}</strong></div><div><span>Results</span><strong>{filtered.length}</strong></div><div><span>First half to second half</span><strong>{change == null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(1)} pts`}</strong></div></div>
      <section className="dashboard-section"><div className="section-heading"><h2>Marks over time</h2><span>Each point is one current result</span></div><MarkChart points={filtered} moving={Number(moving)} /></section>
      <div className="dashboard-grid"><section className="dashboard-section"><div className="section-heading"><h2>By class</h2></div><div className="analysis-bars">{byCourse.map(item => <div className="bar-row" key={item.course.id}><div><strong>{item.course.name}</strong><span>{item.marks.length} results</span></div><div className="bar-track"><span style={{ width: `${Math.max(0, Math.min(100, mean(item.marks.map(point => point.percentage)) ?? 0))}%` }} /></div><b>{fmtPercent(mean(item.marks.map(point => point.percentage)))}</b></div>)}</div></section>
      <section className="dashboard-section"><div className="section-heading"><h2>Mark distribution</h2></div><div className="distribution">{bands.map(band => <div key={band.start}><span>{band.start}–{band.start + 20}{band.start === 80 ? '' : ''}%</span><div className="bar-track"><span style={{ width: `${filtered.length ? band.count / filtered.length * 100 : 0}%` }} /></div><b>{band.count}</b></div>)}</div></section></div>
      <section className="dashboard-section"><div className="section-heading"><h2>Results</h2><span>Current numeric results only</span></div><div className="table-scroll"><table className="data-table"><thead><tr><th>Date</th><th>Assessment</th><th>Class</th><th>Mark</th><th>Percentage</th></tr></thead><tbody>{filtered.slice().reverse().map(item => <tr key={item.result.id}><td>{fmtDate(item.date)}</td><td><Link to={`/assessments/${item.assessment.id}`}>{item.assessment.title}</Link></td><td>{item.course.name}</td><td>{item.result.marks_awarded} / {item.result.max_marks}</td><td>{fmtPercent(item.percentage)}</td></tr>)}</tbody></table></div></section>
    </> : <Empty title="No numeric marks in this selection">Record a result with marks earned and maximum marks, or change the filters.</Empty>}
  </div>;
}
