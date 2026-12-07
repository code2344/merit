import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { allPages, send, type GradingScale, type ScaleValue } from '@/lib/api';
import { Notice } from './page-parts';
export default function GradingScales() {
  const [scales, setScales] = useState<GradingScale[]>([]);
  const [values, setValues] = useState<Record<string, ScaleValue[]>>({});
  const [name, setName] = useState(''); const [labels, setLabels] = useState('');
  const [editing, setEditing] = useState<string | null>(null); const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const all = await allPages<GradingScale>('/grading-scales');
      const entries = await Promise.all(all.map(async scale => [scale.id, await allPages<ScaleValue>(`/grading-scales/${scale.id}/values`)] as const));
      setScales(all); setValues(Object.fromEntries(entries)); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load grading scales'); }
  }, []);
  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);
  function parseValues(text: string) {
    const labels = text.split(',').map(value => value.trim()).filter(Boolean);
    if (!labels.length || new Set(labels).size !== labels.length) throw new Error('Enter at least one unique rating');
    return labels.map((label, position) => ({ label, position }));
  }
  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const nextValues = parseValues(labels);
      const scale = await send<GradingScale>('/grading-scales', 'POST', { name: name.trim() });
      try { await send(`/grading-scales/${scale.id}/values`, 'PUT', { values: nextValues }); }
      catch (reason) { await send(`/grading-scales/${scale.id}`, 'DELETE'); throw reason; }
      setName(''); setLabels(''); await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create scale'); }
    finally { setBusy(false); }
  }
  async function save(id: string) {
    setBusy(true); setError('');
    try { await send(`/grading-scales/${id}/values`, 'PUT', { values: parseValues(draft) }); setEditing(null); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save ratings'); }
    finally { setBusy(false); }
  }
  async function remove(scale: GradingScale) {
    if (!window.confirm(`Delete ${scale.name}?`)) return;
    try { await send(`/grading-scales/${scale.id}`, 'DELETE'); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'This scale is in use or could not be deleted'); }
  }
  return <div className="content-stack"><div><h2>Grading scales</h2><p className="muted">Set the rating columns you use for rubrics. Keep different school systems separate.</p></div>
    {error && <Notice message={error} />}
    {scales.length > 0 && <div className="simple-list">{scales.map(scale => <div key={scale.id}><strong>{scale.name}</strong><span>{(values[scale.id] ?? []).map(value => value.label).join(' · ') || 'No ratings yet'}</span><button className="text-button" onClick={() => { setEditing(scale.id); setDraft((values[scale.id] ?? []).map(value => value.label).join(', ')); }}>Edit ratings</button><button className="text-button destructive" onClick={() => void remove(scale)}>Delete</button>{editing === scale.id && <div className="scale-editor"><label>Ratings in order, separated by commas<input value={draft} onChange={event => setDraft(event.target.value)} /></label><button className="button" disabled={busy} onClick={() => void save(scale.id)}>Save ratings</button></div>}</div>)}</div>}
    <form onSubmit={create} className="inline-form"><h3>Add grading scale</h3><div className="form-grid"><label>Name<input required value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Year 9 rubric" /></label><label>Ratings in order, separated by commas<input required value={labels} onChange={event => setLabels(event.target.value)} placeholder="A, B, C, D, E" /></label></div><button className="button" disabled={busy}>Add scale</button></form>
  </div>;
}
