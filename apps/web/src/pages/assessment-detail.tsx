import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus } from 'lucide-react';
import Attachments from '@/components/attachments';
import RubricWorkspace from '@/components/rubric-workspace';
import { Empty, Notice, PageHead } from '@/components/page-parts';
import { allPages, api, fmtDate, fmtPercent, latestResults, send, type Assessment, type Course, type Result, type Submission } from '@/lib/api';
export default function AssessmentDetail() {
  const { id } = useParams(); const navigate = useNavigate();
  const [assessment, setAssessment] = useState<Assessment | null>(null); const [course, setCourse] = useState<Course | null>(null);
  const [results, setResults] = useState<Result[]>([]); const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState('Overall'); const [marks, setMarks] = useState(''); const [maxMarks, setMaxMarks] = useState('');
  const [grade, setGrade] = useState(''); const [feedback, setFeedback] = useState(''); const [markedAt, setMarkedAt] = useState('');
  const [submissionUrl, setSubmissionUrl] = useState(''); const [submissionNotes, setSubmissionNotes] = useState('');
  const [reflection, setReflection] = useState(''); const [reflectionBusy, setReflectionBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      const [item, markRows, submissionRows] = await Promise.all([
        api<Assessment>(`/assessments/${id}`), allPages<Result>(`/assessments/${id}/results`), allPages<Submission>(`/assessments/${id}/submissions`),
      ]);
      setAssessment(item); setResults(markRows); setSubmissions(submissionRows);
      setReflection(item.student_reflection ?? '');
      setCourse(await api<Course>(`/courses/${item.course_id}`)); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load assessment'); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);
  const globalResults = results.filter(item => !item.rubric_id);
  const current = latestResults(globalResults).filter(item => item.category === category.trim()).sort((a,b) => b.created_at.localeCompare(a.created_at))[0];
  const currentId = current?.id;
  useEffect(() => {
    queueMicrotask(() => {
      setMarks(current?.marks_awarded == null ? '' : String(current.marks_awarded));
      setMaxMarks(current?.max_marks == null ? '' : String(current.max_marks));
      setGrade(current?.grade ?? ''); setFeedback(current?.feedback ?? ''); setMarkedAt(current?.marked_at ?? '');
    });
  }, [current, currentId]);
  async function saveResult(event: FormEvent) {
    event.preventDefault(); if (!id) return; setBusy(true); setError('');
    try {
      await send(`/assessments/${id}/results`, 'POST', { category: category.trim(), marks_awarded: marks ? Number(marks) : null,
        max_marks: maxMarks ? Number(maxMarks) : null, grade: grade.trim() || null, feedback: feedback.trim() || null,
        marked_at: markedAt || null, supersedes_id: current?.id ?? null });
      if (assessment?.status !== 'marked') await send(`/assessments/${id}`, 'PATCH', { status: 'marked' });
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save result'); }
    finally { setBusy(false); }
  }
  async function saveSubmission(event: FormEvent) {
    event.preventDefault(); if (!id) return; setBusy(true); setError('');
    try {
      await send(`/assessments/${id}/submissions`, 'POST', { version: Math.max(0, ...submissions.map(item => item.version)) + 1,
        submission_type: submissions.length ? 'resubmission' : 'final', submission_url: submissionUrl.trim() || null,
        notes: submissionNotes.trim() || null, submitted_at: new Date().toISOString() });
      setSubmissionUrl(''); setSubmissionNotes(''); await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save submission'); }
    finally { setBusy(false); }
  }
  async function changeStatus(value: string) {
    if (!id) return;
    try { setAssessment(await send<Assessment>(`/assessments/${id}`, 'PATCH', { status: value })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not change status'); }
  }
  async function saveReflection(event: FormEvent) {
    event.preventDefault(); if (!id) return; setReflectionBusy(true); setError('');
    try { setAssessment(await send<Assessment>(`/assessments/${id}`, 'PATCH', { student_reflection: reflection.trim() || null })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save reflection'); }
    finally { setReflectionBusy(false); }
  }
  async function removeRecord(kind: 'results' | 'submissions', recordId: string, title: string) {
    if (!window.confirm(`Delete ${title}?`)) return;
    try { await send(`/${kind}/${recordId}`, 'DELETE'); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : `Could not delete ${title}`); }
  }
  async function remove() {
    if (!id || !window.confirm(`Delete ${assessment?.title}? This cannot be undone.`)) return;
    try { await send(`/assessments/${id}`, 'DELETE'); navigate('/assessments'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not delete assessment. Remove its results and files first.'); }
  }
  if (loading) return <p className="muted">Loading assessment…</p>;
  if (!assessment) return <div className="page-stack"><Notice message={error || 'Assessment not found'} /><Link className="text-button" to="/assessments"><ArrowLeft size={16} /> Back to assessments</Link></div>;
  return <div className="page-stack"><Link className="text-button back-link" to="/assessments"><ArrowLeft size={16} /> Assessments</Link>
    <PageHead title={assessment.title} description={`${course?.name ?? 'Class'} · ${assessment.assessment_type || 'Assessment'}${assessment.due_at ? ` · Due ${fmtDate(assessment.due_at)}` : ''}`} action={<select aria-label="Status" value={assessment.status} onChange={event => void changeStatus(event.target.value)}><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="submitted">Submitted</option><option value="marked">Marked</option><option value="exempt">Exempt</option><option value="cancelled">Cancelled</option></select>} />
    {assessment.description && <p className="intro-text">{assessment.description}</p>}{error && <Notice message={error} />}
    <section className="detail-section"><div className="section-heading"><h2>Assessment results</h2><span>{globalResults.length} recorded</span></div>
      {globalResults.length ? <div className="result-list">{globalResults.slice().sort((a,b) => b.created_at.localeCompare(a.created_at)).map(item => <article className="result-row" key={item.id}><div><span className="result-category">{item.category}</span><strong>{item.grade || (item.percentage != null ? fmtPercent(item.percentage) : 'Feedback')}</strong><span>{item.marks_awarded != null && item.max_marks != null ? `${item.marks_awarded} / ${item.max_marks} · ` : ''}{fmtDate(item.marked_at || item.received_at || item.created_at)}{latestResults(globalResults).some(latest => latest.id === item.id) ? ' · Current' : ' · Previous'}</span>{item.feedback && <p>{item.feedback}</p>}</div><button className="text-button destructive" onClick={() => void removeRecord('results', item.id, 'result')}>Delete</button></article>)}</div> : <Empty title="No assessment result">Add a grade, mark or feedback when this task is returned.</Empty>}
      <form onSubmit={saveResult} className="inline-form"><h3>{current ? `Revise ${category}` : 'Record an assessment result'}</h3><div className="form-grid"><label>Result name<input required value={category} onChange={event => setCategory(event.target.value)} placeholder="e.g. Achievement or SEPEP" /></label><label>Grade <span className="optional">optional</span><input value={grade} onChange={event => setGrade(event.target.value)} placeholder="e.g. C−" /></label><label>Marks earned <span className="optional">optional</span><input type="number" min="0" step="0.01" value={marks} onChange={event => setMarks(event.target.value)} /></label><label>Out of <span className="optional">optional</span><input type="number" min="0.01" step="0.01" value={maxMarks} onChange={event => setMaxMarks(event.target.value)} /></label><label>Marked on <span className="optional">optional</span><input type="date" value={markedAt} onChange={event => setMarkedAt(event.target.value)} /></label><label className="wide">Teacher feedback <span className="optional">optional</span><textarea rows={2} value={feedback} onChange={event => setFeedback(event.target.value)} /></label></div><button className="button" disabled={busy || (!marks && !grade.trim() && !feedback.trim())}>Save result</button></form>
    </section>
    <section className="detail-section"><div className="section-heading"><h2>Rubrics</h2></div>{course && <RubricWorkspace assessment={assessment} course={course} results={results} onResultsChanged={refresh} />}</section>
    <section className="detail-section"><div className="section-heading"><h2>Your reflection</h2></div><form onSubmit={saveReflection} className="form-stack narrow-form"><label>Notes on this assessment<textarea rows={4} value={reflection} onChange={event => setReflection(event.target.value)} /></label><button className="button" disabled={reflectionBusy}>{reflectionBusy ? 'Saving…' : 'Save reflection'}</button></form></section>
    <section className="detail-section"><div className="section-heading"><h2>Submissions</h2><span>{submissions.length} versions</span></div>{submissions.length > 0 && <div className="simple-list">{submissions.map(item => <div key={item.id}><strong>Version {item.version}</strong><span>{fmtDate(item.submitted_at || item.created_at)} · {item.submission_type}</span>{item.submission_url && <a href={item.submission_url} target="_blank" rel="noreferrer">Open link</a>}<button className="text-button destructive" onClick={() => void removeRecord('submissions', item.id, 'submission')}>Delete</button>{item.notes && <p>{item.notes}</p>}</div>)}</div>}
      <form onSubmit={saveSubmission} className="inline-form"><h3>Add submission</h3><div className="form-grid"><label>Link <span className="optional">optional</span><input type="url" value={submissionUrl} onChange={event => setSubmissionUrl(event.target.value)} placeholder="https://" /></label><label>Notes <span className="optional">optional</span><input value={submissionNotes} onChange={event => setSubmissionNotes(event.target.value)} /></label></div><button className="button" disabled={busy}><Plus size={16} /> Add version</button></form>
    </section>
    <section className="detail-section"><div className="section-heading"><h2>Files</h2></div><Attachments assessmentId={assessment.id} /></section>
    <div className="danger-zone"><button className="text-button destructive" onClick={() => void remove()}>Delete assessment</button></div>
  </div>;
}
