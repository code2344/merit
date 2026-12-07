import { useEffect, useMemo, useState } from 'react';
import { api, type Assessment, type Course, type Result } from './api';
export type AnalysisResult = Result & { assessment_title: string; course_id: string; course_name: string; academic_year: number; rubric_name: string | null };
export type AnalysisRating = { id: string; result_id: string; criterion_id: string; rating: string | null; marks_awarded: number | null; feedback: string | null; criterion_title: string; course_criterion_id: string | null; course_criterion_title: string | null; rubric_name: string | null; category: string; course_id: string; course_name: string; academic_year: number; assessment_id: string; assessment_title: string };
export type MarkPoint = { result: AnalysisResult; assessment: Assessment; course: Course; percentage: number; date: string };
export type GradePoint = { result: AnalysisResult; assessment: Assessment; course: Course; grade: string; date: string };
export function useMarks(assessments: Assessment[], courses: Course[], loading: boolean) {
  const [results, setResults] = useState<AnalysisResult[]>([]); const [ratings, setRatings] = useState<AnalysisRating[]>([]);
  const [busy, setBusy] = useState(true); const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<{ results: AnalysisResult[]; ratings: AnalysisRating[] }>('/me/analysis').then(value => {
      if (active) { setResults(value.results); setRatings(value.ratings); setError(''); }
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load analysis'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);
  const joined = useMemo(() => loading ? [] : results.flatMap(result => {
    const assessment = assessments.find(item => item.id === result.assessment_id);
    const course = courses.find(item => item.id === result.course_id);
    if (!assessment || !course || result.rubric_id) return [];
    return [{ result, assessment, course, date: result.marked_at || result.received_at || result.created_at }];
  }), [results, assessments, courses, loading]);
  const points = useMemo<MarkPoint[]>(() => joined.flatMap(item => item.result.percentage == null ? [] : [{ ...item, percentage: item.result.percentage! }]).sort((a,b) => a.date.localeCompare(b.date)), [joined]);
  const grades = useMemo<GradePoint[]>(() => joined.flatMap(item => item.result.grade ? [{ ...item, grade: item.result.grade }] : []).sort((a,b) => a.date.localeCompare(b.date)), [joined]);
  const rubricGrades = useMemo<GradePoint[]>(() => loading ? [] : results.flatMap(result => {
    if (!result.rubric_id || !result.grade) return [];
    const assessment = assessments.find(item => item.id === result.assessment_id);
    const course = courses.find(item => item.id === result.course_id);
    return assessment && course ? [{ result, assessment, course, grade: result.grade, date: result.marked_at || result.received_at || result.created_at }] : [];
  }).sort((a,b) => a.date.localeCompare(b.date)), [results, assessments, courses, loading]);
  return { points, grades, rubricGrades, results, ratings, busy, error };
}
export const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
