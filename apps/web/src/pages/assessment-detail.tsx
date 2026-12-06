import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Plus } from 'lucide-react';
import Attachments from '@/components/attachments';
import { Empty, Notice, PageHead } from '@/components/page-parts';
import { allPages, api, fmtDate, fmtPercent, latestResults, send, type Assessment, type Course, type Result, type Submission } from '@/lib/api';

type Criterion = { id: string; title: string; code: string | null; max_marks: number | null; position: number };
export default function AssessmentDetail() {
  const { id } = useParams(); const navigate = useNavigate();
  const [assessment, setAssessment] = useState<Assessment | null>(null); const [course, setCourse] = useState<Course | null>(null);
  const [results, setResults] = useState<Result[]>([]); const [submissions, setSubmissions] = useState<Submission[]>([]); const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [marks, setMarks] = useState(''); const [maxMarks, setMaxMarks] = useState(''); const [grade, setGrade] = useState(''); const [feedback, setFeedback] = useState(''); const [markedAt, setMarkedAt] = useState('');
  const [submissionUrl, setSubmissionUrl] = useState(''); const [submissionNotes, setSubmissionNotes] = useState(''); const [criterionTitle, setCriterionTitle] = useState(''); const [criterionMax, setCriterionMax] = useState('');
  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      const [item, marksRows, submissionRows, criterionRows] = await Promise.all([
        api<Assessment>(`/assessments/${id}`), allPages<Result>(`/assessments/${id}/results`), allPages<Submission>(`/assessments/${id}/submissions`), allPages<Criterion>(`/assessments/${id}/criteria`),
      ]);
      setAssessment(item); setResults(marksRows); setSubmissions(submissionRows); setCriteria(criterionRows);
      setCourse(await api<Course>(`/courses/${item.course_id}`)); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load assessment'); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);
  const current = latestResults(results).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  async function saveResult(event: FormEvent) {
    event.preventDefault(); if (!id) return; setBusy(true); setError('');
    try {
      await send(`/assessments/${id}/results`, 'POST', { marks_awarded: marks ? Number(marks) : null, max_marks: maxMarks ? Number(maxMarks) : null,
        grade: grade.trim() || null, feedback: feedback.trim() || null, marked_at: markedAt || null, supersedes_id: current?.id ?? null });
      if (assessment?.status !== 'marked') await send(`/assessments/${id}`, 'PATCH', { status: 'marked' });
      setMarks(''); setMaxMarks(''); setGrade(''); setFeedback(''); setMarkedAt(''); await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save result'); }
    finally { setBusy(false); }
  }
  async function saveSubmission(event: FormEvent) {
    event.preventDefault(); if (!id) return; setBusy(true); setError('');
    try { await send(`/assessments/${id}/submissions`, 'POST', { version: Math.max(0, ...submissions.map(item => item.version)) + 1, submission_type: submissions.length ? 'resubmission' : 'final', submission_url: submissionUrl.trim() || null, notes: submissionNotes.trim() || null, submitted_at: new Date().toISOString() });
      setSubmissionUrl(''); setSubmissionNotes(''); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save submission'); }
    finally { setBusy(false); }
  }
  async function saveCriterion(event: FormEvent) {
    event.preventDefault(); if (!id) return; setBusy(true); setError('');
    try { await send(`/assessments/${id}/criteria`, 'POST', { title: criterionTitle.trim(), max_marks: criterionMax ? Number(criterionMax) : null, position: criteria.length });
      setCriterionTitle(''); setCriterionMax(''); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save criterion'); }
    finally { setBusy(false); }
  }
  async function changeStatus(value: string) {
    if (!id) return; try { setAssessment(await send<Assessment>(`/assessments/${id}`, 'PATCH', { status: value })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not change status'); }
  }
  async function removeRecord(kind: 'results' | 'submissions' | 'criteria', recordId: string, title: string) {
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
    <section className="detail-section"><div className="section-heading"><h2>Results</h2><span>{results.length} recorded</span></div>
      {results.length ? <div className="result-list">{results.slice().sort((a,b) => b.created_at.localeCompare(a.created_at)).map(item => <article className="result-row" key={item.id}><div><strong>{item.grade || fmtPercent(item.percentage)}</strong><span>{item.marks_awarded != null && item.max_marks != null ? `${item.marks_awarded} / ${item.max_marks} · ` : ''}{fmtDate(item.marked_at || item.received_at || item.created_at)}{item.id === current?.id ? ' · Current' : ' · Previous'}</span>{item.feedback && <p>{item.feedback}</p>}</div><button className="text-button destructive" onClick={() => void removeRecord('results', item.id, 'result')}>Delete</button></article>)}</div> : <Empty title="No result recorded">Add marks or a grade when the assessment is returned.</Empty>}
      <form onSubmit={saveResult} className="inline-form"><h3>{current ? 'Record a revised result' : 'Record a result'}</h3><div className="form-grid"><label>Marks earned<input type="number" min="0" step="0.01" value={marks} onChange={event => setMarks(event.target.value)} /></label><label>Out of<input type="number" min="0.01" step="0.01" value={maxMarks} onChange={event => setMaxMarks(event.target.value)} /></label><label>Grade<input value={grade} onChange={event => setGrade(event.target.value)} placeholder="e.g. A" /></label><label>Marked on<input type="date" value={markedAt} onChange={event => setMarkedAt(event.target.value)} /></label><label className="wide">Feedback<textarea rows={2} value={feedback} onChange={event => setFeedback(event.target.value)} /></label></div><button className="button" disabled={busy || (!marks && !grade)}>Save result</button></form>
    </section>
    <section className="detail-section"><div className="section-heading"><h2>Submissions</h2><span>{submissions.length} versions</span></div>{submissions.length > 0 && <div className="simple-list">{submissions.map(item => <div key={item.id}><strong>Version {item.version}</strong><span>{fmtDate(item.submitted_at || item.created_at)} · {item.submission_type}</span>{item.submission_url && <a href={item.submission_url} target="_blank" rel="noreferrer">Open link</a>}<button className="text-button destructive" onClick={() => void removeRecord('submissions', item.id, 'submission')}>Delete</button>{item.notes && <p>{item.notes}</p>}</div>)}</div>}
      <form onSubmit={saveSubmission} className="inline-form"><h3>Add submission</h3><div className="form-grid"><label>Link <span className="optional">optional</span><input type="url" value={submissionUrl} onChange={event => setSubmissionUrl(event.target.value)} placeholder="https://" /></label><label>Notes <span className="optional">optional</span><input value={submissionNotes} onChange={event => setSubmissionNotes(event.target.value)} /></label></div><button className="button" disabled={busy}><Plus size={16} /> Add version</button></form>
    </section>
    <section className="detail-section"><div className="section-heading"><h2>Marking criteria</h2><span>{criteria.length} criteria</span></div>{criteria.length > 0 && <div className="simple-list">{criteria.map(item => <div key={item.id}><strong>{item.title}</strong><span>{item.max_marks != null ? `Out of ${item.max_marks}` : 'No mark scale'}</span><button className="text-button destructive" onClick={() => void removeRecord('criteria', item.id, 'criterion')}>Delete</button></div>)}</div>}
      <form onSubmit={saveCriterion} className="inline-form"><h3>Add criterion</h3><div className="form-grid"><label>Title<input required value={criterionTitle} onChange={event => setCriterionTitle(event.target.value)} /></label><label>Maximum marks <span className="optional">optional</span><input type="number" min="0.01" step="0.01" value={criterionMax} onChange={event => setCriterionMax(event.target.value)} /></label></div><button className="button" disabled={busy}><Plus size={16} /> Add criterion</button></form>
    </section>
    <section className="detail-section"><div className="section-heading"><h2>Files</h2></div><Attachments assessmentId={assessment.id} /></section>
    <div className="danger-zone"><button className="text-button destructive" onClick={() => void remove()}>Delete assessment</button></div>
  </div>;
}
