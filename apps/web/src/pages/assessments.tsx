import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, ArrowUpRight } from 'lucide-react';
import { fmtDate, send, type Assessment } from '@/lib/api';
import { useWorkspace } from '@/lib/workspace';
import { Empty, Notice, PageHead } from '@/components/page-parts';
const statuses = ['pending', 'in_progress', 'submitted', 'marked', 'exempt', 'cancelled'];
const label = (value: string) => value.replaceAll('_', ' ');
export default function Assessments() {
  const { courses, assessments, loading, error, refresh } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Assessment | 'new' | null>(null);
  const [courseId, setCourseId] = useState(''); const [title, setTitle] = useState(''); const [type, setType] = useState('');
  const [due, setDue] = useState(''); const [maxMarks, setMaxMarks] = useState(''); const [weighting, setWeighting] = useState('');
  const [description, setDescription] = useState(''); const [status, setStatus] = useState('pending');
  const [busy, setBusy] = useState(false); const [formError, setFormError] = useState('');
  const selected = params.get('course') ?? '';
  const visible = assessments.filter(item => !selected || item.course_id === selected).sort((a, b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'));
  function open(item: Assessment | 'new') {
    setEditing(item); setCourseId(item === 'new' ? selected || courses[0]?.id || '' : item.course_id);
    setTitle(item === 'new' ? '' : item.title); setType(item === 'new' ? '' : item.assessment_type ?? '');
    setDue(item === 'new' ? '' : item.due_at ? new Date(item.due_at).toISOString().slice(0, 16) : '');
    setMaxMarks(item === 'new' ? '' : String(item.max_marks ?? '')); setWeighting(item === 'new' ? '' : String(item.weighting ?? ''));
    setDescription(item === 'new' ? '' : item.description ?? ''); setStatus(item === 'new' ? 'pending' : item.status); setFormError('');
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!editing) return; setBusy(true); setFormError('');
    const payload = { course_id: courseId, title: title.trim(), assessment_type: type.trim() || null, due_at: due ? new Date(due).toISOString() : null,
      max_marks: maxMarks ? Number(maxMarks) : null, weighting: weighting ? Number(weighting) : null, description: description.trim() || null, status };
    try { await send(editing === 'new' ? '/assessments' : `/assessments/${editing.id}`, editing === 'new' ? 'POST' : 'PATCH', payload); setEditing(null); await refresh(); }
    catch (reason) { setFormError(reason instanceof Error ? reason.message : 'Could not save assessment'); }
    finally { setBusy(false); }
  }
  return <div className="page-stack"><PageHead title="Assessments" description="Track tasks from assignment through marking." action={<button className="button primary" onClick={() => open('new')} disabled={!courses.length}><Plus size={17} /> Add assessment</button>} />
    {error && <Notice message={error} />}
    <div className="toolbar"><label className="compact-label">Class<select value={selected} onChange={event => setParams(event.target.value ? { course: event.target.value } : {})}><option value="">All classes</option>{courses.map(course => <option value={course.id} key={course.id}>{course.name} · {course.academic_year}</option>)}</select></label><span className="muted">{visible.length} assessments</span></div>
    {editing && <form onSubmit={save} className="editor"><div className="editor-head"><h2>{editing === 'new' ? 'New assessment' : 'Edit assessment'}</h2><button type="button" className="text-button" onClick={() => setEditing(null)}>Close</button></div>
      <div className="form-grid"><label>Class<select required value={courseId} onChange={event => setCourseId(event.target.value)}>{courses.map(course => <option value={course.id} key={course.id}>{course.name} · {course.academic_year}</option>)}</select></label><label>Title<input required autoFocus value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label>Type <span className="optional">optional</span><input value={type} onChange={event => setType(event.target.value)} placeholder="e.g. Essay, exam, project" /></label><label>Status<select value={status} onChange={event => setStatus(event.target.value)}>{statuses.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label>Due date <span className="optional">optional</span><input type="datetime-local" value={due} onChange={event => setDue(event.target.value)} /></label><label>Maximum marks <span className="optional">optional</span><input type="number" min="0.01" step="0.01" value={maxMarks} onChange={event => setMaxMarks(event.target.value)} /></label>
      <label>Weighting % <span className="optional">optional</span><input type="number" min="0" max="100" step="0.01" value={weighting} onChange={event => setWeighting(event.target.value)} /></label><label className="wide">Description <span className="optional">optional</span><textarea rows={2} value={description} onChange={event => setDescription(event.target.value)} /></label></div>
      {formError && <p className="form-error" role="alert">{formError}</p>}<div className="form-actions"><button disabled={busy} className="button primary">{busy ? 'Saving…' : 'Save assessment'}</button></div>
    </form>}
    {loading ? <p className="muted">Loading assessments…</p> : !courses.length ? <Empty title="Add a class first" action={<Link className="button" to="/courses">Go to classes</Link>}>Assessments belong to a class.</Empty> : visible.length ? <div className="list-section">{visible.map(item => <article className="assessment-row" key={item.id}><div><span className={`status status-${item.status}`}>{label(item.status)}</span><h2><Link to={`/assessments/${item.id}`}>{item.title}</Link></h2><p>{courses.find(course => course.id === item.course_id)?.name ?? 'Class'} · {item.assessment_type || 'Assessment'}</p></div><div className="assessment-meta"><span>Due {fmtDate(item.due_at)}</span><span>{item.max_marks ? `Out of ${item.max_marks}` : 'No mark scale'}</span></div><button className="text-button" onClick={() => open(item)}>Edit</button><Link className="icon-link" aria-label={`Open ${item.title}`} to={`/assessments/${item.id}`}><ArrowUpRight size={19} /></Link></article>)}</div> : <Empty title="No assessments here" action={<button className="button" onClick={() => open('new')}>Add assessment</button>}>Create one when you get a task or an existing mark to record.</Empty>}
  </div>;
}
