import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Plus } from 'lucide-react';
import { api, fmtDate, fmtPercent, type Stats } from '@/lib/api';
import { useWorkspace } from '@/lib/workspace';
import { useMarks, mean } from '@/lib/analysis';
import MarkChart from '@/components/mark-chart';
import { Empty, Notice, PageHead } from '@/components/page-parts';
import { useAuth } from '@/lib/use-auth';
export default function Overview() {
  const { user } = useAuth();
  const { courses, assessments, loading, error } = useWorkspace();
  const { points, grades, busy: marksBusy, error: marksError } = useMarks(assessments, courses, loading);
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => { api<Stats>('/me/stats').then(setStats).catch(() => {}); }, []);
  const coming = assessments.filter(item => item.status !== 'marked' && item.status !== 'cancelled' && item.status !== 'exempt').sort((a,b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999')).slice(0, 5);
  const recent = [...grades.map(item => ({ ...item, label: item.grade })),
    ...points.filter(item => !item.result.grade).map(item => ({ ...item, label: fmtPercent(item.percentage) }))]
    .sort((a,b) => b.date.localeCompare(a.date)).slice(0, 5);
  return <div className="page-stack"><PageHead title={`Hello, ${user?.display_name?.split(' ')[0] || 'there'}.`} description="Here is how your work is going." action={<Link className="button primary" to="/assessments"><Plus size={17} /> Add assessment</Link>} />
    {error && <Notice message={error} />}{marksError && <Notice message={marksError} />}
    <div className="stat-strip"><div><span>Average mark</span><strong>{fmtPercent(stats?.average_percentage ?? mean(points.map(item => item.percentage)))}</strong></div><div><span>Marked</span><strong>{stats?.marked_count ?? '—'}</strong></div><div><span>Still in progress</span><strong>{stats?.pending_count ?? '—'}</strong></div><div><span>Classes</span><strong>{stats?.course_count ?? '—'}</strong></div></div>
    <section className="dashboard-section"><div className="section-heading"><h2>Marks over time</h2><Link className="text-button" to="/analysis">Explore analysis <ArrowUpRight size={16} /></Link></div>{loading || marksBusy ? <p className="muted">Loading marks…</p> : <MarkChart points={points} />}</section>
    <div className="dashboard-grid"><section className="dashboard-section"><div className="section-heading"><h2>Coming up</h2><Link className="text-button" to="/assessments">All assessments</Link></div>{coming.length ? <div className="compact-list">{coming.map(item => <Link key={item.id} to={`/assessments/${item.id}`}><span><strong>{item.title}</strong><small>{courses.find(course => course.id === item.course_id)?.name}</small></span><time>{item.due_at ? fmtDate(item.due_at) : item.status.replaceAll('_', ' ')}</time></Link>)}</div> : <Empty title="Nothing coming up">Add a task or update an assessment to see it here.</Empty>}</section>
      <section className="dashboard-section"><div className="section-heading"><h2>Recent results</h2><Link className="text-button" to="/analysis">View all</Link></div>{recent.length ? <div className="compact-list">{recent.map(item => <Link key={item.result.id} to={`/assessments/${item.assessment.id}`}><span><strong>{item.assessment.title}</strong><small>{item.course.name} · {item.result.category} · {fmtDate(item.date)}</small></span><b>{item.label}</b></Link>)}</div> : <Empty title="No results yet">Record a grade or mark on an assessment to see it here.</Empty>}</section></div>
  </div>;
}
