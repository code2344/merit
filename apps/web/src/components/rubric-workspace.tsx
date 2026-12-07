import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { allPages, send, latestResults, type Assessment, type Course, type CourseCriterion, type Criterion, type CriterionDescriptor, type CriterionResult, type GradingScale, type Result, type Rubric, type RubricTemplate, type RubricTemplateVersion, type ScaleValue } from '@/lib/api';
import { Empty, Notice } from './page-parts';

type RatingInput = { criterion_id: string; rating: string | null; marks_awarded: number | null; feedback: string | null };
function RubricSection({ rubric, rows, scale, values, results, descriptors, onChange }: {
  rubric: Rubric; rows: Criterion[]; scale?: GradingScale; values: ScaleValue[]; results: Result[];
  descriptors: Record<string, CriterionDescriptor[]>; onChange: () => Promise<void>;
}) {
  const current = latestResults(results).filter(item => item.rubric_id === rubric.id && item.category === 'Overall').sort((a,b) => b.created_at.localeCompare(a.created_at))[0];
  const currentId = current?.id;
  const [entries, setEntries] = useState<Record<string, RatingInput>>({}); const [grade, setGrade] = useState(''); const [feedback, setFeedback] = useState('');
  const [editingDescriptors, setEditingDescriptors] = useState<string | null>(null); const [descriptorDraft, setDescriptorDraft] = useState<Record<string,string>>({});
  const [editingFeedback, setEditingFeedback] = useState<string | null>(null); const [feedbackDraft, setFeedbackDraft] = useState('');
  const [showDescriptors, setShowDescriptors] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { queueMicrotask(() => { setGrade(current?.grade ?? ''); setFeedback(current?.feedback ?? ''); }); }, [current, currentId]);
  useEffect(() => {
    if (!currentId) { queueMicrotask(() => setEntries({})); return; }
    let active = true;
    allPages<CriterionResult>(`/results/${currentId}/criteria`).then(rows => {
      if (active) setEntries(Object.fromEntries(rows.map(row => [row.criterion_id, { criterion_id: row.criterion_id, rating: row.rating, marks_awarded: row.marks_awarded, feedback: row.feedback }])));
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load rubric ratings'); });
    return () => { active = false; };
  }, [currentId]);
  async function ensureResult() {
    if (current) return current.id;
    const created = await send<Result>(`/assessments/${rubric.assessment_id}/results`, 'POST', { rubric_id: rubric.id, category: 'Overall' });
    return created.id;
  }
  async function saveEntries(next: Record<string, RatingInput>) {
    setBusy(true); setError('');
    try {
      const resultId = await ensureResult();
      await send(`/results/${resultId}/criteria`, 'PUT', { criteria: Object.values(next).filter(item => item.rating || item.marks_awarded != null || item.feedback) });
      setEntries(next);
      if (!current) await onChange();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save rubric rating'); }
    finally { setBusy(false); }
  }
  async function choose(row: Criterion, rating: string | null) {
    const previous = entries[row.id];
    const next = { ...entries, [row.id]: { criterion_id: row.id, rating: previous?.rating === rating ? null : rating, marks_awarded: previous?.marks_awarded ?? null, feedback: previous?.feedback ?? null } };
    await saveEntries(next);
  }
  async function saveRowDetails(row: Criterion) {
    const previous = entries[row.id];
    const next = { ...entries, [row.id]: { criterion_id: row.id, rating: previous?.rating ?? null, marks_awarded: previous?.marks_awarded ?? null, feedback: feedbackDraft.trim() || null } };
    await saveEntries(next); setEditingFeedback(null);
  }
  async function saveGrade(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await send(`/assessments/${rubric.assessment_id}/results`, 'POST', { rubric_id: rubric.id, category: 'Overall', grade: grade.trim() || null, feedback: feedback.trim() || null, supersedes_id: current?.id ?? null });
      await onChange();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save rubric grade'); }
    finally { setBusy(false); }
  }
  async function saveDescriptors(row: Criterion) {
    setBusy(true); setError('');
    try {
      await send(`/criteria/${row.id}/descriptors`, 'PUT', { descriptors: Object.entries(descriptorDraft).filter(([, description]) => description.trim()).map(([rating, description]) => ({ rating, description: description.trim() })) });
      setEditingDescriptors(null); await onChange();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save descriptors'); }
    finally { setBusy(false); }
  }
  const ordered = rows.slice().sort((a,b) => a.position - b.position || a.title.localeCompare(b.title));
  return <div className="rubric-block"><div className="section-heading"><div><h3>{rubric.name}</h3><p className="muted">{scale?.name || 'Freeform ratings'}{rubric.relative_weight ? ` · Weight ${rubric.relative_weight}` : ''}</p></div><div className="rubric-grade">{current?.grade || (current?.feedback ? 'Feedback only' : 'No grade')}</div></div>
    {values.length > 0 && <button className="text-button" onClick={() => setShowDescriptors(!showDescriptors)}>{showDescriptors ? 'Hide descriptors' : 'Show descriptors'}</button>}
    {error && <Notice message={error} />}
    {ordered.length ? <div className="rubric-scroll"><table className="rubric-table"><thead><tr><th>Criterion</th>{values.map(value => <th key={value.id}>{value.label}</th>)}{!values.length && <th>Rating</th>}<th>Details</th></tr></thead><tbody>{ordered.map(row => {
      const entry = entries[row.id]; const selected = entry?.rating ?? null;
      const selectedDescriptor = descriptors[row.id]?.find(item => item.rating === selected);
      return <tr key={row.id}><th scope="row"><strong>{row.title}</strong>{row.relative_weight != null && <small>Weight {row.relative_weight}</small>}{row.description && <small>{row.description}</small>}{selectedDescriptor && <small className="selected-descriptor">{selectedDescriptor.description}</small>}</th>
        {values.length ? values.map(value => <td key={value.id}><button type="button" className={`rating-cell ${selected === value.label ? 'selected' : ''} ${showDescriptors ? 'expanded' : ''}`} aria-label={`${row.title}: ${value.label}${selected === value.label ? ', selected' : ''}`} aria-pressed={selected === value.label} disabled={busy} title={descriptors[row.id]?.find(item => item.rating === value.label)?.description || value.label} onClick={() => void choose(row, value.label)}><span>{selected === value.label ? value.label : '·'}</span>{showDescriptors && <small>{descriptors[row.id]?.find(item => item.rating === value.label)?.description || ''}</small>}</button></td>) : <td><input className="rating-input" aria-label={`${row.title} rating`} value={selected ?? ''} onChange={event => setEntries({ ...entries, [row.id]: { criterion_id: row.id, rating: event.target.value || null, marks_awarded: entry?.marks_awarded ?? null, feedback: entry?.feedback ?? null } })} /></td>}
        <td><button className="text-button" onClick={() => { setEditingFeedback(editingFeedback === row.id ? null : row.id); setFeedbackDraft(entry?.feedback ?? ''); }}>Feedback</button>{values.length > 0 && <button className="text-button" onClick={() => { setEditingDescriptors(editingDescriptors === row.id ? null : row.id); setDescriptorDraft(Object.fromEntries(values.map(value => [value.label, descriptors[row.id]?.find(item => item.rating === value.label)?.description ?? '']))); }}>Descriptors</button>}</td></tr>;
    })}</tbody></table></div> : <Empty title="No rows in this rubric">Add a row to record a rating for a skill or standard.</Empty>}
    {!values.length && ordered.length > 0 && <button className="button" disabled={busy} onClick={() => void saveEntries(entries)}>Save ratings</button>}
    {ordered.map(row => <div key={row.id}>{editingFeedback === row.id && <div className="rubric-detail-edit"><strong>{row.title} feedback</strong><textarea rows={2} value={feedbackDraft} onChange={event => setFeedbackDraft(event.target.value)} /><button className="button" disabled={busy} onClick={() => void saveRowDetails(row)}>Save feedback</button></div>}{editingDescriptors === row.id && <div className="rubric-detail-edit"><strong>{row.title} descriptors</strong><div className="form-grid">{values.map(value => <label key={value.id}>{value.label}<textarea rows={2} value={descriptorDraft[value.label] ?? ''} onChange={event => setDescriptorDraft({ ...descriptorDraft, [value.label]: event.target.value })} /></label>)}</div><button className="button" disabled={busy} onClick={() => void saveDescriptors(row)}>Save descriptors</button></div>}</div>)}
    <form onSubmit={saveGrade} className="inline-form"><h3>{current ? 'Record a revised rubric grade' : 'Record rubric grade or feedback'}</h3><div className="form-grid"><label>Grade <span className="optional">optional</span><input value={grade} onChange={event => setGrade(event.target.value)} placeholder="e.g. C−" /></label><label className="wide">Teacher feedback <span className="optional">optional</span><textarea rows={2} value={feedback} onChange={event => setFeedback(event.target.value)} /></label></div><button className="button" disabled={busy || (!grade.trim() && !feedback.trim())}>Save rubric result</button></form>
  </div>;
}

export default function RubricWorkspace({ assessment, course, results, onResultsChanged }: { assessment: Assessment; course: Course; results: Result[]; onResultsChanged: () => Promise<void> }) {
  const [rubrics, setRubrics] = useState<Rubric[]>([]); const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [courseCriteria, setCourseCriteria] = useState<CourseCriterion[]>([]); const [scales, setScales] = useState<GradingScale[]>([]);
  const [scaleValues, setScaleValues] = useState<Record<string,ScaleValue[]>>({}); const [descriptors, setDescriptors] = useState<Record<string,CriterionDescriptor[]>>({});
  const [name, setName] = useState(''); const [scaleId, setScaleId] = useState(''); const [rubricWeight, setRubricWeight] = useState('');
  const [rowRubric, setRowRubric] = useState(''); const [rowTitle, setRowTitle] = useState(''); const [courseCriterionId, setCourseCriterionId] = useState(''); const [rowWeight, setRowWeight] = useState('');
  const [editingRubric, setEditingRubric] = useState<Rubric | null>(null); const [editingRow, setEditingRow] = useState<Criterion | null>(null);
  const [templates, setTemplates] = useState<RubricTemplate[]>([]); const [templateId, setTemplateId] = useState('');
  const [versions, setVersions] = useState<RubricTemplateVersion[]>([]); const [versionId, setVersionId] = useState('');
  const [templateName, setTemplateName] = useState(''); const [templateSource, setTemplateSource] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const [nextRubrics, nextCriteria, nextCourseCriteria, nextScales, nextTemplates] = await Promise.all([
        allPages<Rubric>(`/assessments/${assessment.id}/rubrics`), allPages<Criterion>(`/assessments/${assessment.id}/criteria`), allPages<CourseCriterion>(`/courses/${course.id}/criteria`), allPages<GradingScale>('/grading-scales'), allPages<RubricTemplate>('/rubric-templates'),
      ]);
      const scaleIds = [...new Set([course.grading_scale_id, ...nextRubrics.map(item => item.grading_scale_id)].filter((id): id is string => Boolean(id)))];
      const [valuePairs, descriptorPairs] = await Promise.all([
        Promise.all(scaleIds.map(async id => [id, await allPages<ScaleValue>(`/grading-scales/${id}/values`)] as const)),
        Promise.all(nextCriteria.map(async item => [item.id, await allPages<CriterionDescriptor>(`/criteria/${item.id}/descriptors`)] as const)),
      ]);
      setRubrics(nextRubrics); setCriteria(nextCriteria); setCourseCriteria(nextCourseCriteria); setScales(nextScales); setTemplates(nextTemplates);
      setScaleValues(Object.fromEntries(valuePairs)); setDescriptors(Object.fromEntries(descriptorPairs)); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load rubrics'); }
  }, [assessment.id, course.id, course.grading_scale_id]);
  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);
  useEffect(() => {
    if (!templateId) { queueMicrotask(() => { setVersions([]); setVersionId(''); }); return; }
    let active = true;
    allPages<RubricTemplateVersion>(`/rubric-templates/${templateId}/versions`).then(rows => {
      if (active) { setVersions(rows); setVersionId(rows[0]?.id ?? ''); }
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load template versions'); });
    return () => { active = false; };
  }, [templateId]);
  async function saveTemplate(event: FormEvent) {
    event.preventDefault(); if (!templateSource) return; setBusy(true); setError('');
    try {
      await send('/rubric-templates', 'POST', { name: templateName.trim(), rubric_id: templateSource });
      setTemplateName(''); setTemplateSource(''); await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save template'); }
    finally { setBusy(false); }
  }
  async function saveTemplateVersion(rubricId: string, selectedTemplateId: string) {
    setBusy(true); setError('');
    try {
      await send(`/rubric-templates/${selectedTemplateId}/versions`, 'POST', { rubric_id: rubricId });
      if (selectedTemplateId === templateId) {
        const next = await allPages<RubricTemplateVersion>(`/rubric-templates/${selectedTemplateId}/versions`);
        setVersions(next); setVersionId(next[0]?.id ?? '');
      }
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save template version'); }
    finally { setBusy(false); }
  }
  async function applyTemplate() {
    if (!versionId) return; setBusy(true); setError('');
    try { await send(`/assessments/${assessment.id}/rubrics/from-template`, 'POST', { version_id: versionId }); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not add rubric from template'); }
    finally { setBusy(false); }
  }
  async function addRubric(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { await send(editingRubric ? `/rubrics/${editingRubric.id}` : `/assessments/${assessment.id}/rubrics`, editingRubric ? 'PATCH' : 'POST', { name: name.trim(), position: editingRubric?.position ?? rubrics.length, grading_scale_id: scaleId || null, relative_weight: rubricWeight ? Number(rubricWeight) : null });
      setName(''); setScaleId(''); setRubricWeight(''); setEditingRubric(null); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not add rubric'); }
    finally { setBusy(false); }
  }
  async function addRow(event: FormEvent) {
    event.preventDefault(); if (!rowRubric) return; setBusy(true); setError('');
    try { await send(editingRow ? `/criteria/${editingRow.id}` : `/assessments/${assessment.id}/criteria`, editingRow ? 'PATCH' : 'POST', { rubric_id: rowRubric, course_criterion_id: courseCriterionId || null, title: rowTitle.trim(), relative_weight: rowWeight ? Number(rowWeight) : null, position: editingRow?.position ?? criteria.filter(item => item.rubric_id === rowRubric).length });
      setRowTitle(''); setCourseCriterionId(''); setRowWeight(''); setEditingRow(null); setRowRubric(''); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not add rubric row'); }
    finally { setBusy(false); }
  }
  async function removeRubric(item: Rubric) {
    if (!window.confirm(`Delete rubric ${item.name}?`)) return;
    try { await send(`/rubrics/${item.id}`, 'DELETE'); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Remove its rows and results before deleting the rubric'); }
  }
  function editRubric(item: Rubric) {
    setEditingRubric(item); setName(item.name); setScaleId(item.grading_scale_id ?? ''); setRubricWeight(item.relative_weight == null ? '' : String(item.relative_weight));
  }
  function editRow(item: Criterion) {
    setEditingRow(item); setRowRubric(item.rubric_id ?? ''); setRowTitle(item.title);
    setCourseCriterionId(item.course_criterion_id ?? ''); setRowWeight(item.relative_weight == null ? '' : String(item.relative_weight));
  }
  async function removeRow(item: Criterion) {
    if (!window.confirm(`Delete ${item.title}?`)) return;
    try { await send(`/criteria/${item.id}`, 'DELETE'); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'This row has recorded ratings and cannot be deleted'); }
  }
  return <div className="content-stack">{error && <Notice message={error} />}
    {rubrics.length ? rubrics.map(rubric => <div className="rubric-section" key={rubric.id}><RubricSection rubric={rubric} rows={criteria.filter(item => item.rubric_id === rubric.id)} scale={scales.find(scale => scale.id === (rubric.grading_scale_id || course.grading_scale_id))} values={scaleValues[rubric.grading_scale_id || course.grading_scale_id || ''] ?? []} results={results} descriptors={descriptors} onChange={onResultsChanged} />
      <div className="rubric-actions"><button className="text-button" onClick={() => { setEditingRow(null); setRowTitle(''); setCourseCriterionId(''); setRowWeight(''); setRowRubric(rowRubric === rubric.id ? '' : rubric.id); }}>Add rubric row</button><button className="text-button" onClick={() => editRubric(rubric)}>Edit rubric</button><button className="text-button" onClick={() => { setTemplateSource(rubric.id); setTemplateName(rubric.name); }}>Save as template</button><button className="text-button destructive" onClick={() => void removeRubric(rubric)}>Delete rubric</button></div>
      {templateSource === rubric.id && <form onSubmit={saveTemplate} className="inline-form"><h3>Save rubric template</h3><div className="form-grid"><label>Template name<input required value={templateName} onChange={event => setTemplateName(event.target.value)} /></label></div><div className="row-actions"><button className="button" disabled={busy}>Save template</button><button type="button" className="text-button" onClick={() => setTemplateSource('')}>Cancel</button></div>{templates.length > 0 && <div className="row-actions"><label>Update existing template<select value={templateId} onChange={event => setTemplateId(event.target.value)}><option value="">Choose template</option>{templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button type="button" className="text-button" disabled={busy || !templateId} onClick={() => void saveTemplateVersion(rubric.id, templateId)}>Save new version</button></div>}</form>}
      {rowRubric === rubric.id && <form onSubmit={addRow} className="inline-form"><h3>{editingRow ? `Edit ${editingRow.title}` : `Add row to ${rubric.name}`}</h3><div className="form-grid"><label>Course criterion <span className="optional">optional</span><select value={courseCriterionId} onChange={event => { const value = event.target.value; setCourseCriterionId(value); if (value) setRowTitle(courseCriteria.find(item => item.id === value)?.title ?? ''); }}><option value="">Custom row</option>{courseCriteria.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label><label>Row title<input required value={rowTitle} onChange={event => setRowTitle(event.target.value)} /></label><label>Relative weight <span className="optional">optional</span><input type="number" min="0.001" step="0.001" value={rowWeight} onChange={event => setRowWeight(event.target.value)} /></label></div><button className="button" disabled={busy}>{editingRow ? 'Save row' : 'Add row'}</button></form>}
      <div className="rubric-row-actions">{criteria.filter(item => item.rubric_id === rubric.id).map(item => <span key={item.id} className="row-actions"><button className="text-button" onClick={() => editRow(item)}>Edit {item.title}</button><button className="text-button destructive" onClick={() => void removeRow(item)}>Remove</button></span>)}</div>
    </div>) : <Empty title="No rubrics yet">Create a rubric for each independently graded part of this assessment.</Empty>}
    {criteria.some(item => !item.rubric_id) && <div className="rubric-section"><h3>Ungrouped criteria</h3><div className="simple-list">{criteria.filter(item => !item.rubric_id).map(item => <div key={item.id}><strong>{item.title}</strong><button className="text-button destructive" onClick={() => void removeRow(item)}>Delete</button></div>)}</div></div>}
    <form onSubmit={addRubric} className="inline-form"><h3>{editingRubric ? `Edit ${editingRubric.name}` : 'Add rubric'}</h3><div className="form-grid"><label>Name<input required value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Science Inquiry" /></label><label>Rating scale <span className="optional">optional</span><select value={scaleId} onChange={event => setScaleId(event.target.value)}><option value="">Use class default</option>{scales.map(scale => <option key={scale.id} value={scale.id}>{scale.name}</option>)}</select></label><label>Relative weight <span className="optional">optional</span><input type="number" min="0.001" step="0.001" value={rubricWeight} onChange={event => setRubricWeight(event.target.value)} /></label></div><div className="row-actions"><button className="button" disabled={busy}>{editingRubric ? 'Save rubric' : 'Add rubric'}</button>{editingRubric && <button type="button" className="text-button" onClick={() => { setEditingRubric(null); setName(''); setScaleId(''); setRubricWeight(''); }}>Cancel</button>}</div></form>
    {templates.length > 0 && <div className="inline-form"><h3>Add from template</h3><div className="form-grid"><label>Template<select value={templateId} onChange={event => setTemplateId(event.target.value)}><option value="">Choose template</option>{templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Version<select value={versionId} onChange={event => setVersionId(event.target.value)} disabled={!templateId}><option value="">Choose version</option>{versions.map(item => <option key={item.id} value={item.id}>Version {item.version}</option>)}</select></label></div><button className="button" disabled={busy || !versionId} onClick={() => void applyTemplate()}>Add rubric</button></div>}
  </div>;
}
