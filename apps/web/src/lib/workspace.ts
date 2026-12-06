import { useCallback, useEffect, useState } from 'react';
import { allPages, type Assessment, type Course, type Result } from './api';
export function useWorkspace() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const [nextCourses, nextAssessments] = await Promise.all([allPages<Course>('/courses'), allPages<Assessment>('/assessments')]);
      setCourses(nextCourses); setAssessments(nextAssessments); setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load your work'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);
  return { courses, assessments, loading, error, refresh };
}
export async function loadResults(assessments: Assessment[]) {
  const batches = await Promise.all(assessments.map(assessment => allPages<Result>(`/assessments/${assessment.id}/results`)));
  return batches.flat();
}
