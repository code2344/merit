import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, FileUp, Trash2 } from 'lucide-react';
import { allPages, api, bytes, fmtDate, send, type Attachment } from '@/lib/api';
import { Empty, Notice } from './page-parts';
const categories = ['task_sheet', 'rubric', 'draft', 'submission', 'marked_work', 'feedback', 'result_screenshot', 'correspondence', 'supporting_evidence', 'other'];
const label = (value: string) => value.replaceAll('_', ' ');
export default function Attachments({ assessmentId }: { assessmentId: string }) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState('task_sheet');
  const [busy, setBusy] = useState(''); const [error, setError] = useState('');
  const refresh = useCallback(async () => { try { setFiles(await allPages<Attachment>(`/assessments/${assessmentId}/attachments`)); setError(''); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load files'); } }, [assessmentId]);
  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);
  async function upload(event: FormEvent) {
    event.preventDefault(); if (!file) return;
    if (file.size > 50 * 1024 * 1024) { setError('Files must be 50 MB or smaller'); return; }
    setBusy('Calculating checksum…'); setError('');
    try {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      setBusy('Preparing upload…');
      const ticket = await send<{ attachment: Attachment; upload_url: string; method: string; headers: Record<string, string> }>(`/assessments/${assessmentId}/attachments`, 'POST', {
        filename: file.name, mime_type: file.type || 'application/octet-stream', size_bytes: file.size, sha256, category,
      });
      setBusy('Uploading…');
      const response = await fetch(ticket.upload_url, { method: ticket.method, headers: ticket.headers, body: file });
      if (!response.ok) throw new Error(`Upload failed (${response.status}). Check the R2 bucket CORS settings and try again.`);
      setBusy('Verifying…');
      await send(`/attachments/${ticket.attachment.id}/complete`, 'POST');
      setFile(null); const input = document.getElementById(`file-${assessmentId}`) as HTMLInputElement | null; if (input) input.value = '';
      await refresh();
    } catch (reason) { await refresh(); setError(reason instanceof Error ? reason.message : 'Could not upload file'); }
    finally { setBusy(''); }
  }
  async function download(item: Attachment) {
    try { const ticket = await api<{ download_url: string }>(`/attachments/${item.id}/download`); window.location.assign(ticket.download_url); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not download file'); }
  }
  async function verify(item: Attachment) {
    try { await send(`/attachments/${item.id}/complete`, 'POST'); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not verify upload'); }
  }
  async function remove(item: Attachment) {
    if (!window.confirm(`Delete ${item.filename}?`)) return;
    try { await send(`/attachments/${item.id}`, 'DELETE'); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not delete file'); }
  }
  return <div className="content-stack"><form onSubmit={upload} className="upload-form"><label>File<input id={`file-${assessmentId}`} type="file" required onChange={event => setFile(event.target.files?.[0] ?? null)} /></label><label>Category<select value={category} onChange={event => setCategory(event.target.value)}>{categories.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label><button className="button primary" disabled={!file || Boolean(busy)}><FileUp size={16} /> {busy || 'Upload file'}</button></form>
    {error && <Notice message={error} />}
    {files.length ? <div className="file-list">{files.map(item => <div className="file-row" key={item.id}><div className="file-name"><strong>{item.filename}</strong><span>{label(item.category)} · {bytes(item.size_bytes)} · {fmtDate(item.uploaded_at)}{item.status !== 'ready' ? ` · ${item.status}` : ''}</span></div><div className="row-actions">{item.status === 'pending' && <button className="text-button" onClick={() => void verify(item)}>Verify upload</button>}{item.status === 'ready' && <button className="icon-button" aria-label={`Download ${item.filename}`} onClick={() => void download(item)}><Download size={17} /></button>}<button className="icon-button" aria-label={`Delete ${item.filename}`} onClick={() => void remove(item)}><Trash2 size={17} /></button></div></div>)}</div> : <Empty title="No files attached">Upload the task sheet, marked work, feedback, or any other supporting file.</Empty>}
  </div>;
}
