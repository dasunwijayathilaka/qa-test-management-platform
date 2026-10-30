import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth, type Role } from '../auth';
import { ErrorBanner, Field, LoadingBlock, severityBadge, statusBadge, SuccessBanner } from '../components/ui';

interface LinkedExecution {
  execution_id: string;
  status: string;
  executed_at: string;
  test_case_title: string;
  test_case_id: string;
  executed_by_name: string;
  linked_at: string;
}

interface DefectDetail {
  id: string;
  project_id: string;
  display_key: string;
  project_name: string;
  title: string;
  description: string;
  severity: string;
  status: string;
  assigned_to: string | null;
  assignee_name: string | null;
  reported_by: string;
  reporter_name: string;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  executions: LinkedExecution[];
}

interface UserOption {
  id: string;
  displayName: string;
  role: Role;
}

/** Mirrors the documented server-side lifecycle; the server re-validates every transition. */
const ALLOWED: Record<string, string[]> = {
  open: ['in_progress', 'resolved', 'rejected'],
  in_progress: ['resolved', 'open'],
  resolved: ['closed', 'open'],
  closed: ['open'],
  rejected: ['open']
};

export default function DefectDetailPage() {
  const { defectId = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManage = user!.role === 'admin' || user!.role === 'qa_lead';

  const [detail, setDetail] = useState<DefectDetail | null>(null);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('major');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [defect, userList] = await Promise.all([
        api.get<DefectDetail>(`/api/defects/${defectId}`),
        api.get<UserOption[]>('/api/auth/users')
      ]);
      setDetail(defect);
      setUsers(userList);
      setTitle(defect.title);
      setDescription(defect.description);
      setSeverity(defect.severity);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [defectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = async (body: Record<string, unknown>, success: string) => {
    setBusy(true);
    setError('');
    try {
      await api.patch(`/api/defects/${defectId}`, body);
      setNotice(success);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const saveEdits = async () => {
    await patch({ title: title.trim(), description: description.trim(), severity }, 'Defect updated.');
  };

  const removeLink = async (executionId: string) => {
    setBusy(true);
    setError('');
    try {
      await api.delete(`/api/executions/${executionId}/defects/${defectId}`);
      setNotice('Link removed.');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteDefect = async () => {
    setBusy(true);
    setError('');
    try {
      await api.delete(`/api/defects/${defectId}`);
      navigate(`/defects?project=${detail!.project_id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  if (loading && !detail) return <LoadingBlock label="Loading defect" />;
  if (!detail) return <ErrorBanner message={error || 'Defect not found'} />;

  const transitions = ALLOWED[detail.status] ?? [];

  return (
    <>
      <div className="page-head">
        <div>
          <nav className="muted" aria-label="Breadcrumb">
            <Link to="/defects">Defects</Link> / <span className="mono">{detail.display_key}</span>
          </nav>
          <h1>{detail.title}</h1>
          <p className="subtitle">
            {severityBadge(detail.severity)} {statusBadge(detail.status)}{' '}
            <span className="muted">· reported by {detail.reporter_name} on {new Date(detail.created_at).toLocaleDateString()}</span>
          </p>
        </div>
        {canManage && (
          <button className="btn btn-danger" disabled={busy} onClick={() => void deleteDefect()}>
            Delete defect
          </button>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={notice} onDismiss={() => setNotice('')} />

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Status & assignment</h2>
          </div>
          <dl className="detail-list">
            <dt>Project</dt>
            <dd>{detail.project_name}</dd>
            <dt>Assignee</dt>
            <dd>{detail.assignee_name ?? <span className="muted">unassigned</span>}</dd>
            <dt>Resolved at</dt>
            <dd>{detail.resolved_at ? new Date(detail.resolved_at).toLocaleString() : <span className="muted">not resolved</span>}</dd>
            <dt>Last updated</dt>
            <dd>{new Date(detail.updated_at).toLocaleString()}</dd>
          </dl>

          {canManage && (
            <>
              <Field label="Assign to" htmlFor="def-assignee">
                <select
                  id="def-assignee"
                  value={detail.assigned_to ?? ''}
                  disabled={busy}
                  onChange={(e) => void patch({ assignedTo: e.target.value || null }, 'Assignee updated.')}
                >
                  <option value="">Unassigned</option>
                  {users
                    .filter((u) => u.role !== 'tester')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName} ({u.role.replace('_', ' ')})
                      </option>
                    ))}
                </select>
              </Field>

              <div className="field">
                <label>Move to</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {transitions.map((next) => (
                    <button
                      key={next}
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => void patch({ status: next }, `Status changed to ${next.replace('_', ' ')}.`)}
                    >
                      {next.replace('_', ' ')}
                    </button>
                  ))}
                  {transitions.length === 0 && <span className="muted">No further transitions.</span>}
                </div>
                <small className="hint">Allowed transitions are defined by the server-side lifecycle and re-validated on every request.</small>
              </div>
            </>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Content</h2>
          </div>
          {canManage ? (
            <>
              <Field label="Title" htmlFor="def-title" required>
                <input id="def-title" value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={300} />
              </Field>
              <Field label="Severity" htmlFor="def-severity" required>
                <select id="def-severity" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                  {['blocker', 'critical', 'major', 'minor', 'trivial'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="Description" htmlFor="def-desc">
                <textarea id="def-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={8000} />
              </Field>
              <div className="form-actions">
                <button className="btn btn-primary" disabled={busy} onClick={() => void saveEdits()}>
                  {busy ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </>
          ) : (
            <dl className="detail-list">
              <dt>Title</dt>
              <dd>{detail.title}</dd>
              <dt>Description</dt>
              <dd>{detail.description || <span className="muted">No description</span>}</dd>
            </dl>
          )}
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2>Linked failed executions</h2>
          <span className="muted">{detail.executions.length} linked</span>
        </div>
        {detail.executions.length === 0 ? (
          <div className="empty-state">
            <h3>No linked executions</h3>
            <p>Link this defect from a failed execution in the test case view.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Test case</th>
                  <th>Executed</th>
                  <th>By</th>
                  <th>Linked at</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {detail.executions.map((row) => (
                  <tr key={row.execution_id}>
                    <td>
                      <button className="btn-link" onClick={() => navigate(`/cases/${row.test_case_id}`)}>
                        {row.test_case_title}
                      </button>
                    </td>
                    <td className="muted">{new Date(row.executed_at).toLocaleString()}</td>
                    <td>{row.executed_by_name}</td>
                    <td className="muted">{new Date(row.linked_at).toLocaleString()}</td>
                    <td>
                      <div className="row-actions">
                        {canManage && (
                          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void removeLink(row.execution_id)}>
                            Unlink
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
