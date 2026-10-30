import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage, type PageMeta } from '../api';
import { ErrorBanner, Field, LoadingBlock, Modal, Pagination, priorityBadge, statusBadge, SuccessBanner } from '../components/ui';

interface CaseDetail {
  id: string;
  project_id: string;
  project_key: string;
  project_name: string;
  title: string;
  objective: string;
  preconditions: string;
  steps: string[];
  expected_result: string;
  priority: string;
  case_type: string;
  is_mandatory: boolean;
  archived_at: string | null;
  module_name: string | null;
  category_name: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

interface ExecutionRow {
  id: string;
  status: string;
  notes: string;
  build: string;
  duration_ms: number | null;
  executed_at: string;
  executed_by_name: string;
  linked_defects: number;
}

interface DefectOption {
  id: string;
  display_key: string;
  title: string;
  status: string;
  severity: string;
}

export default function CaseDetailPage() {
  const { caseId = '' } = useParams();
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [executions, setExecutions] = useState<ExecutionRow[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [status, setStatus] = useState('pass');
  const [notes, setNotes] = useState('');
  const [build, setBuild] = useState('');
  const [duration, setDuration] = useState('');
  const [busy, setBusy] = useState(false);

  const [linkTarget, setLinkTarget] = useState<ExecutionRow | null>(null);
  const [defects, setDefects] = useState<DefectOption[]>([]);
  const [selectedDefect, setSelectedDefect] = useState('');
  const [linkError, setLinkError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [info, history] = await Promise.all([
        api.get<CaseDetail>(`/api/cases/${caseId}`),
        api.list<ExecutionRow>(`/api/cases/${caseId}/executions?page=${page}&pageSize=10`)
      ]);
      setDetail(info);
      setExecutions(history.data);
      setMeta(history.meta);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [caseId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const runCase = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post(`/api/cases/${caseId}/executions`, {
        status,
        notes: notes.trim(),
        build: build.trim(),
        durationMs: duration ? Number(duration) : null
      });
      setNotes('');
      setDuration('');
      setNotice('Execution recorded.');
      setPage(1);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const openLink = async (execution: ExecutionRow) => {
    setLinkTarget(execution);
    setSelectedDefect('');
    setLinkError('');
    try {
      const result = await api.list<DefectOption>(`/api/projects/${detail!.project_id}/defects?pageSize=100`);
      setDefects(result.data);
    } catch (err) {
      setLinkError(errorMessage(err));
    }
  };

  const submitLink = async () => {
    if (!linkTarget || !selectedDefect) return;
    setBusy(true);
    setLinkError('');
    try {
      await api.post(`/api/executions/${linkTarget.id}/defects`, { defectId: selectedDefect });
      setLinkTarget(null);
      setNotice('Defect linked to execution.');
      await load();
    } catch (err) {
      setLinkError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (executionId: string, defectId: string) => {
    setError('');
    try {
      await api.delete(`/api/executions/${executionId}/defects/${defectId}`);
      setNotice('Link removed.');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (loading && !detail) return <LoadingBlock label="Loading test case" />;
  if (!detail) return <ErrorBanner message={error || 'Test case not found'} />;

  return (
    <>
      <div className="page-head">
        <div>
          <nav className="muted" aria-label="Breadcrumb">
            <Link to="/projects">Projects</Link> / <Link to={`/projects/${detail.project_id}`}>{detail.project_key}</Link> / Cases
          </nav>
          <h1>{detail.title}</h1>
          <p className="subtitle">
            {priorityBadge(detail.priority)} <span className="badge badge-muted">{detail.case_type}</span>{' '}
            {detail.archived_at && <span className="badge badge-warning">archived</span>}{' '}
            {detail.is_mandatory && <span className="badge badge-info">mandatory</span>}
          </p>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={notice} onDismiss={() => setNotice('')} />

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Details</h2>
          </div>
          <dl className="detail-list">
            <dt>Module</dt>
            <dd>{detail.module_name ?? 'Unassigned'}</dd>
            <dt>Category</dt>
            <dd>{detail.category_name ?? 'Unassigned'}</dd>
            <dt>Created by</dt>
            <dd>{detail.created_by_name}</dd>
            <dt>Objective</dt>
            <dd>{detail.objective || <span className="muted">Not specified</span>}</dd>
            <dt>Preconditions</dt>
            <dd>{detail.preconditions || <span className="muted">None</span>}</dd>
            <dt>Steps</dt>
            <dd>
              {detail.steps.length === 0 ? (
                <span className="muted">No steps recorded</span>
              ) : (
                <ol className="steps-list">
                  {detail.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              )}
            </dd>
            <dt>Expected result</dt>
            <dd>{detail.expected_result || <span className="muted">Not specified</span>}</dd>
          </dl>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Run test</h2>
          </div>
          <form onSubmit={runCase}>
            <div className="form-grid">
              <Field label="Status" htmlFor="run-status" required>
                <select id="run-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="pass">Pass</option>
                  <option value="fail">Fail</option>
                  <option value="blocked">Blocked</option>
                  <option value="not_run">Not run</option>
                </select>
              </Field>
              <Field label="Build" htmlFor="run-build">
                <input id="run-build" value={build} placeholder="e.g. build-1.4" onChange={(e) => setBuild(e.target.value)} maxLength={60} />
              </Field>
              <Field label="Duration (ms)" htmlFor="run-duration">
                <input id="run-duration" type="number" min={0} max={86400000} value={duration} onChange={(e) => setDuration(e.target.value)} />
              </Field>
            </div>
            <Field label="Notes" htmlFor="run-notes">
              <textarea id="run-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
            </Field>
            <div className="form-actions">
              <button className="btn btn-primary" disabled={busy || detail.archived_at !== null}>
                {busy ? 'Recording…' : 'Record execution'}
              </button>
            </div>
            {detail.archived_at && <p className="muted">Archived test cases cannot be executed.</p>}
          </form>
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2>Execution history</h2>
          <span className="muted">Immutable record of every run</span>
        </div>
        {executions.length === 0 ? (
          <div className="empty-state">
            <h3>No executions yet</h3>
            <p>Record the first run using the form above.</p>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Status</th>
                    <th>Build</th>
                    <th>By</th>
                    <th>Duration</th>
                    <th>Notes</th>
                    <th style={{ textAlign: 'right' }}>Linked defects</th>
                  </tr>
                </thead>
                <tbody>
                  {executions.map((row) => (
                    <tr key={row.id}>
                      <td className="muted">{new Date(row.executed_at).toLocaleString()}</td>
                      <td>{statusBadge(row.status)}</td>
                      <td className="mono">{row.build || '—'}</td>
                      <td>{row.executed_by_name}</td>
                      <td>{row.duration_ms != null ? `${row.duration_ms} ms` : '—'}</td>
                      <td>{row.notes || <span className="muted">—</span>}</td>
                      <td>
                        <div className="row-actions">
                          <span>{row.linked_defects}</span>
                          {row.status === 'fail' && (
                            <button className="btn btn-ghost btn-sm" onClick={() => void openLink(row)}>
                              Link defect
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={meta} onChange={setPage} />
          </>
        )}
      </section>

      {linkTarget && (
        <Modal title="Link a defect" onClose={() => setLinkTarget(null)}>
          <ErrorBanner message={linkError} onDismiss={() => setLinkError('')} />
          <p className="muted">
            Only executions with status <strong>fail</strong> may link defects (enforced by API and database).
          </p>
          <Field label="Defect" htmlFor="link-defect" required>
            <select id="link-defect" value={selectedDefect} onChange={(e) => setSelectedDefect(e.target.value)}>
              <option value="">Select a defect…</option>
              {defects.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.display_key} · {d.title} ({d.status})
                </option>
              ))}
            </select>
          </Field>
          <div className="form-actions">
            <button className="btn btn-ghost" onClick={() => setLinkTarget(null)}>Cancel</button>
            <button className="btn btn-primary" disabled={!selectedDefect || busy} onClick={() => void submitLink()}>
              {busy ? 'Linking…' : 'Link defect'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
