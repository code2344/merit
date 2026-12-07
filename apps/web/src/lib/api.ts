export type Course = { id: string; name: string; course_code: string | null; academic_year: number; semester: number | null; year_level: number | null; teacher: string | null; level: number | null; credit_points: number | null; colour: string | null; description: string | null; grading_scale_id: string | null; archived: boolean; created_at: string };
export type Assessment = { id: string; course_id: string; title: string; description: string | null; assessment_type: string | null; status: string; assigned_date: string | null; due_at: string | null; max_marks: number | null; weighting: number | null; source_url: string | null; notes: string | null; student_reflection: string | null; created_at: string; updated_at: string };
export type Result = { id: string; assessment_id: string; category: string; rubric_id: string | null; marks_awarded: number | null; max_marks: number | null; percentage: number | null; grade: string | null; feedback: string | null; marker: string | null; marked_at: string | null; received_at: string | null; supersedes_id: string | null; created_at: string };
export type GradingScale = { id: string; name: string; created_at: string };
export type ScaleValue = { id: string; scale_id: string; label: string; position: number };
export type CourseCriterion = { id: string; course_id: string; code: string | null; title: string; description: string | null; position: number; created_at: string };
export type Rubric = { id: string; assessment_id: string; name: string; position: number; relative_weight: number | null; grading_scale_id: string | null; created_at: string };
export type RubricTemplate = { id: string; name: string; latest_version: number; created_at: string };
export type RubricTemplateVersion = { id: string; template_id: string; version: number; created_at: string };
export type Criterion = { id: string; assessment_id: string; rubric_id: string | null; course_criterion_id: string | null; code: string | null; title: string; description: string | null; max_marks: number | null; weighting: number | null; relative_weight: number | null; position: number; created_at: string };
export type CriterionDescriptor = { criterion_id: string; rating: string; description: string };
export type CriterionResult = { id: string; result_id: string; criterion_id: string; rating: string | null; marks_awarded: number | null; feedback: string | null };
export type Submission = { id: string; assessment_id: string; version: number; submission_type: string; submitted_at: string | null; submission_url: string | null; notes: string | null; created_at: string };
export type Attachment = { id: string; assessment_id: string; filename: string; mime_type: string; size_bytes: number; category: string; description: string | null; status: string; uploaded_at: string; completed_at: string | null };
export type User = { id: string; email: string; username: string; display_name: string; role: string; enabled: boolean; must_change_password: boolean };
export type Stats = { course_count: number; assessment_count: number; marked_count: number; pending_count: number; average_percentage: number | null };
export type Storage = { used_bytes: number; pending_bytes: number; quota_bytes: number };
export type Page<T> = { data: T[]; pagination: { total: number; limit: number; offset: number } };

const base = '/api/v1';
let accessToken = sessionStorage.getItem('merit_session');
export const hasSession = () => Boolean(accessToken);
export function setSession(token: string | null) {
  accessToken = token;
  if (token) sessionStorage.setItem('merit_session', token);
  else { sessionStorage.removeItem('merit_session'); sessionStorage.removeItem('merit_user'); }
}
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (options.body && typeof options.body === 'string') headers.set('Content-Type', 'application/json');
  const response = await fetch(`${base}${path}`, { ...options, headers, cache: 'no-store' });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.error?.message ?? `Request failed (${response.status})`;
    if (response.status === 401 && path !== '/auth/login') {
      setSession(null);
      window.dispatchEvent(new Event('merit:session-ended'));
    }
    throw new ApiError(response.status, message);
  }
  return body as T;
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  return (await request<{ data: T }>(path, options)).data;
}
export const send = <T>(path: string, method: string, data?: unknown) => api<T>(path, { method, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
export async function allPages<T>(path: string): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 100) {
    const separator = path.includes('?') ? '&' : '?';
    const response = await request<Page<T>>(`${path}${separator}limit=100&offset=${offset}`);
    rows.push(...response.data);
    if (rows.length >= response.pagination.total || response.data.length === 0) return rows;
  }
}
export const fmtDate = (value: string | null | undefined) => value ? new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(/^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value)) : '—';
export const fmtPercent = (value: number | null | undefined) => value == null ? '—' : `${Number(value.toFixed(1))}%`;
export const bytes = (value: number) => value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MB` : `${Math.round(value / 1024)} KB`;
export const latestResults = (results: Result[]) => {
  const superseded = new Set(results.map(result => result.supersedes_id).filter(Boolean));
  return results.filter(result => !superseded.has(result.id));
};
