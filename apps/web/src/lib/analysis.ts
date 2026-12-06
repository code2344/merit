import { useEffect, useMemo, useState } from 'react';
import { latestResults, type Assessment, type Course, type Result } from './api';
import { loadResults } from './workspace';
export type MarkPoint = { result: Result; assessment: Assessment; course: Course; percentage: number; date: string };
export function useMarks(assessments: Assessment[], courses: Course[], loading: boolean) {
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(true); const [error, setError] = useState('');
  useEffect(() => {
    if (loading) return;
    let active = true;
    loadResults(assessments).then(value => { if (active) { setResults(value); setError(''); } }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load results'); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [assessments, loading]);
  const points = useMemo(() => latestResults(results).flatMap(result => {
    const assessment = assessments.find(item => item.id === result.assessment_id);
    const course = courses.find(item => item.id === assessment?.course_id);
    const percentage = result.percentage ?? (result.marks_awarded != null && result.max_marks ? result.marks_awarded / result.max_marks * 100 : null);
    if (!assessment || !course || percentage == null) return [];
    return [{ result, assessment, course, percentage, date: result.marked_at || result.received_at || result.created_at }];
  }).sort((a, b) => a.date.localeCompare(b.date)), [results, assessments, courses]);
  return { points, results, busy, error };
}
export const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
