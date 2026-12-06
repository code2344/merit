import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Plus, ArrowUpRight } from 'lucide-react';
import { send, type Course } from '@/lib/api';
import { useWorkspace } from '@/lib/workspace';
import { Empty, Notice, PageHead } from '@/components/page-parts';

const currentYear = new Date().getFullYear();
export default function Courses() {
  const { courses, assessments, loading, error, refresh } = useWorkspace();
  const [editing, setEditing] = useState<Course | 'new' | null>(null);
  const [name, setName] = useState(''); const [code, setCode] = useState('');
  const [year, setYear] = useState(String(currentYear)); const [teacher, setTeacher] = useState('');
  const [description, setDescription] = useState(''); const [busy, setBusy] = useState(false); const [formError, setFormError] = useState('');
  const active = courses.filter(course => !course.archived).sort((a, b) => b.academic_year - a.academic_year || a.name.localeCompare(b.name));
  const archived = courses.filter(course => course.archived);
  function open(course: Course | 'new') {
    setEditing(course); setName(course === 'new' ? '' : course.name); setCode(course === 'new' ? '' : course.course_code ?? '');
    setYear(String(course === 'new' ? currentYear : course.academic_year)); setTeacher(course === 'new' ? '' : course.teacher ?? '');
    setDescription(course === 'new' ? '' : course.description ?? ''); setFormError('');
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!editing) return;
    setBusy(true); setFormError('');
    const payload = { name: name.trim(), course_code: code.trim() || null, academic_year: Number(year), teacher: teacher.trim() || null, description: description.trim() || null };
    try { await send(editing === 'new' ? '/courses' : `/courses/${editing.id}`, editing === 'new' ? 'POST' : 'PATCH', payload); setEditing(null); await refresh(); }
    catch (reason) { setFormError(reason instanceof Error ? reason.message : 'Could not save class'); }
    finally { setBusy(false); }
  }
  async function toggleArchive(course: Course) {
    try { await send(`/courses/${course.id}`, 'PATCH', { archived: !course.archived }); await refresh(); }
    catch (reason) { setFormError(reason instanceof Error ? reason.message : 'Could not update class'); }
  }
  const renderCourse = (course: Course) => <article className="course-row" key={course.id}>
    <div className="course-year">{course.academic_year}</div><div className="course-body"><div className="course-title"><h2>{course.name}</h2>{course.course_code && <span className="tag">{course.course_code}</span>}</div>
      <p>{[course.teacher, `${assessments.filter(item => item.course_id === course.id).length} assessments`].filter(Boolean).join(' · ')}</p>
      {course.description && <p className="course-description">{course.description}</p>}
    </div><div className="row-actions"><Link to={`/assessments?course=${course.id}`} className="text-button">View assessments <ArrowUpRight size={15} /></Link><button className="text-button" onClick={() => open(course)}>Edit</button><button className="text-button" onClick={() => void toggleArchive(course)}>{course.archived ? 'Restore' : 'Archive'}</button></div>
  </article>;
  return <div className="page-stack"><PageHead title="Classes" description="Keep each subject and year together." action={<button className="button primary" onClick={() => open('new')}><Plus size={17} /> Add class</button>} />
    {error && <Notice message={error} />}{formError && !editing && <Notice message={formError} />}
    {editing && <form onSubmit={save} className="editor"><div className="editor-head"><h2>{editing === 'new' ? 'New class' : 'Edit class'}</h2><button type="button" className="text-button" onClick={() => setEditing(null)}>Close</button></div>
      <div className="form-grid"><label>Class name<input required autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Mathematics" /></label><label>Year<input required type="number" min="1900" max="9999" value={year} onChange={event => setYear(event.target.value)} /></label><label>Code <span className="optional">optional</span><input value={code} onChange={event => setCode(event.target.value)} placeholder="e.g. MATH10" /></label><label>Teacher <span className="optional">optional</span><input value={teacher} onChange={event => setTeacher(event.target.value)} /></label><label className="wide">Notes <span className="optional">optional</span><textarea rows={2} value={description} onChange={event => setDescription(event.target.value)} /></label></div>
      {formError && <p className="form-error" role="alert">{formError}</p>}<div className="form-actions"><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save class'}</button></div>
    </form>}
    {loading ? <p className="muted">Loading classes…</p> : active.length ? <section className="list-section">{active.map(renderCourse)}</section> : <Empty title="No classes yet" action={<button className="button" onClick={() => open('new')}>Add your first class</button>}>Start with a subject you are studying this year.</Empty>}
    {archived.length > 0 && <section><h2 className="section-title">Archived</h2><div className="list-section">{archived.map(renderCourse)}</div></section>}
  </div>;
}
