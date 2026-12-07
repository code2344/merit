import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Empty, Notice, PageHead } from '@/components/page-parts';
import { allPages, api, send, type Assessment, type Course, type CourseCriterion, type GradingScale } from '@/lib/api';
export default function CourseDetail() {
  const { id } = useParams();
  const [course, setCourse] = useState<Course | null>(null); const [criteria, setCriteria] = useState<CourseCriterion[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]); const [scales, setScales] = useState<GradingScale[]>([]);
  const [title, setTitle] = useState(''); const [code, setCode] = useState(''); const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<CourseCriterion | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      const [nextCourse, nextCriteria, nextAssessments, nextScales] = await Promise.all([
        api<Course>(`/courses/${id}`), allPages<CourseCriterion>(`/courses/${id}/criteria`), allPages<Assessment>(`/courses/${id}/assessments`), allPages<GradingScale>('/grading-scales'),
      ]);
      setCourse(nextCourse); setCriteria(nextCriteria); setAssessments(nextAssessments); setScales(nextScales); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load class'); }
  }, [id]);
  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);
  async function saveScale(value: string) {
    if (!id) return;
    try { setCourse(await send<Course>(`/courses/${id}`, 'PATCH', { grading_scale_id: value || null })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save grading scale'); }
  }
  async function saveCriterion(event: FormEvent) {
    event.preventDefault(); if (!id) return; setBusy(true); setError('');
    try {
      const payload = { title: title.trim(), code: code.trim() || null, description: description.trim() || null, position: editing?.position ?? criteria.length };
      await send(editing ? `/course-criteria/${editing.id}` : `/courses/${id}/criteria`, editing ? 'PATCH' : 'POST', payload);
      setTitle(''); setCode(''); setDescription(''); setEditing(null); await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save criterion'); }
    finally { setBusy(false); }
  }
  function edit(item: CourseCriterion) { setEditing(item); setTitle(item.title); setCode(item.code ?? ''); setDescription(item.description ?? ''); }
  async function remove(item: CourseCriterion) {
    if (!window.confirm(`Delete ${item.title}?`)) return;
    try { await send(`/course-criteria/${item.id}`, 'DELETE'); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'This criterion is in use or could not be deleted'); }
  }
  return <div className="page-stack"><Link to="/courses" className="text-button back-link"><ArrowLeft size={16} /> Classes</Link>
    {course ? <><PageHead title={course.name} description={`${course.academic_year}${course.semester ? ` · Semester ${course.semester}` : ''}${course.course_code ? ` · ${course.course_code}` : ''}${course.teacher ? ` · ${course.teacher}` : ''}`} action={<Link to={`/assessments?course=${course.id}`} className="button">View assessments</Link>} />
      {error && <Notice message={error} />}
      <section className="detail-section content-stack"><div><h2>Grading scale</h2><p className="muted">Default rating columns for this class. A rubric can use a different scale.</p></div><label className="narrow-form">Default scale<select value={course.grading_scale_id ?? ''} onChange={event => void saveScale(event.target.value)}><option value="">None</option>{scales.map(scale => <option key={scale.id} value={scale.id}>{scale.name}</option>)}</select></label><Link className="text-button" to="/settings">Manage grading scales</Link></section>
      <section className="detail-section"><div className="section-heading"><h2>Course criteria</h2><span>{criteria.length} defined</span></div>
        {criteria.length ? <div className="simple-list">{criteria.map(item => <div key={item.id}><strong>{item.title}</strong>{item.code && <span>{item.code}</span>}{item.description && <p>{item.description}</p>}<button className="text-button" onClick={() => edit(item)}>Edit</button><button className="text-button destructive" onClick={() => void remove(item)}>Delete</button></div>)}</div> : <Empty title="No course criteria">Add the recurring skills or standards used across assessments in this class.</Empty>}
        <form className="inline-form" onSubmit={saveCriterion}><h3>{editing ? 'Edit course criterion' : 'Add course criterion'}</h3><div className="form-grid"><label>Title<input required value={title} onChange={event => setTitle(event.target.value)} /></label><label>Code <span className="optional">optional</span><input value={code} onChange={event => setCode(event.target.value)} /></label><label className="wide">Description <span className="optional">optional</span><textarea rows={2} value={description} onChange={event => setDescription(event.target.value)} /></label></div><div className="row-actions"><button className="button" disabled={busy}>{editing ? 'Save criterion' : 'Add criterion'}</button>{editing && <button type="button" className="text-button" onClick={() => { setEditing(null); setTitle(''); setCode(''); setDescription(''); }}>Cancel</button>}</div></form>
      </section>
      <section className="detail-section"><div className="section-heading"><h2>Assessments</h2><Link to={`/assessments?course=${course.id}`} className="text-button">See all</Link></div>{assessments.length ? <div className="compact-list">{assessments.map(item => <Link key={item.id} to={`/assessments/${item.id}`}><strong>{item.title}</strong><small>{item.status.replaceAll('_', ' ')}</small></Link>)}</div> : <Empty title="No assessments yet" action={<Link to={`/assessments?course=${course.id}`} className="button">Add assessment</Link>} />}</section>
    </> : <Notice message={error || 'Loading class…'} />}
  </div>;
}
