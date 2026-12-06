import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
export function PageHead({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="page-head"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="head-action">{action}</div>}</div>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty-state"><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;
}
export function Notice({ message }: { message: string }) { return <p className="notice" role="alert">{message}</p>; }
export function LinkButton({ to, children }: { to: string; children: ReactNode }) { return <Link className="button" to={to}>{children}</Link>; }
