import { useState } from 'react';
import { Link } from 'react-router-dom';
import Attachments from '@/components/attachments';
import { Empty, Notice, PageHead } from '@/components/page-parts';
import { useWorkspace } from '@/lib/workspace';
export default function Evidence() {
  const { courses, assessments, loading, error } = useWorkspace();
  const [selected, setSelected] = useState('');
  const currentId = selected || assessments[0]?.id || '';
  const current = assessments.find(item => item.id === currentId);
  return <div className="page-stack"><PageHead title="Evidence" description="Keep task sheets, marked work and feedback beside the assessment they belong to." />
    {error && <Notice message={error} />}
    {loading ? <p className="muted">Loading assessments…</p> : assessments.length ? <><div className="toolbar"><label className="compact-label">Assessment<select value={currentId} onChange={event => setSelected(event.target.value)}>{assessments.map(item => <option key={item.id} value={item.id}>{item.title} · {courses.find(course => course.id === item.course_id)?.name}</option>)}</select></label>{current && <Link to={`/assessments/${current.id}`} className="text-button">Open assessment</Link>}</div>{current && <section className="detail-section"><Attachments assessmentId={current.id} /></section>}</> : <Empty title="No assessments yet" action={<Link className="button" to="/assessments">Go to assessments</Link>}>Add an assessment before attaching a file.</Empty>}
  </div>;
}
