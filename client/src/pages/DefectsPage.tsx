import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage, type PageMeta } from '../api';
import { useAuth } from '../auth';
import { EmptyState, ErrorBanner, Field, LoadingBlock, Modal, Pagination, severityBadge, statusBadge, SuccessBanner } from '../components/ui';

interface ProjectOption {
  id: string;
  project_key: string;
  name: string;
}

interface DefectRow {
  id: string;
  display_key: string;
  title: string;
  severity: string;
  status: string;
  assignee_name: string | null;
  reporter_name: string;
  linked_executions: number;
  created_at: string;
}

const STATUSES = ['', 'open', 'in_progress', 'resolved', 'closed', 'rejected'];
const SEVERITIES = ['', 'blocker', 'critical', 'major', 'minor', 'trivial'];

export default function DefectsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const projectId = params.get('project') ?? '';

  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [items, setItems] = useState<DefectRow[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [draft, setDraft] = useState({ query: '', status: '', severity: '' });
  const [filters, setFilters] = useState({ query: '', status: '', severity: '' });

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', severity: 'major' });
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '10',
        query: filters.query,
        status: filters.status,
        severity: filters.severity
      });
      const result = await api.list<DefectRow>(`/api/projects/${projectId}/defects?${qs.toString()}`);
      setItems(result.data);
      setMeta(result.meta);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, page, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    api
      .list<ProjectOption>('/api/projects?pageSize=100')
      .then((r) => {
        setProjects(r.data);
        if (!projectId && r.data.length > 0) {
          const next = new URLSearchParams(params);
          next.set('project', r.data[0].id);
          setParams(next, { replace: true });
        }
      })
      .catch((err) => setError(errorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectProject = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('project', value);
    else next.delete('project');
    setParams(next, { replace: true });
    setPage(1);
  };

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!projectId) return;
    setBusy(true);
    setFormError('');
    try {
      const created = await api.post<{ id: string }>(`/api/projects/${projectId}/defects`, {
        title: form.title.trim(),
        description: form.description.trim(),
        severity: form.severity
      });
      setShowCreate(false);
      setForm({ title: '', description: '', severity: 'major' });
      setNotice('Defect reported.');
      navigate(`/defects/${created.id}`);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Defects</h1>
          <p className="subtitle">Reported issues linked to failed test executions.</p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="field" style={{ marginBottom: 0, minWidth: 220 }}>
            <label htmlFor="def-project">Project</label>
            <select id="def-project" value={projectId} onChange={(e) => selectProject(e.target.value)}>
              <option value="">Select a project…</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_key} · {p.name}
                </option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary" disabled={!projectId} onClick={() => { setFormError(''); setShowCreate(true); }}>
            Report defect
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={notice} onDismiss={() => setNotice('')} />

      <div className="filters">
        <div className="field search">
          <label htmlFor="d-query">Search</label>
          <input
            id="d-query"
            value={draft.query}
            placeholder="Title, description or key"
            onChange={(e) => setDraft((f) => ({ ...f, query: e.target.value }))}
            onKeyDown={(e) => { if (e.key === 'Enter') { setFilters(draft); setPage(1); } }}
          />
        </div>
        <div className="field">
          <label htmlFor="d-status">Status</label>
          <select id="d-status" value={draft.status} onChange={(e) => setDraft((f) => ({ ...f, status: e.target.value }))}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s ? s.replace('_', ' ') : 'All'}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="d-severity">Severity</label>
          <select id="d-severity" value={draft.severity} onChange={(e) => setDraft((f) => ({ ...f, severity: e.target.value }))}>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>{s || 'All'}</option>
            ))}
          </select>
        </div>
        <button className="btn btn-ghost" onClick={() => { setFilters(draft); setPage(1); }}>Apply</button>
        {(filters.query || filters.status || filters.severity) && (
          <button
            className="btn btn-ghost"
            onClick={() => {
              const cleared = { query: '', status: '', severity: '' };
              setDraft(cleared);
              setFilters(cleared);
              setPage(1);
            }}
          >
            Clear
          </button>
        )}
      </div>

      <div className="card">
        {!projectId ? (
          <EmptyState title="Select a project" hint="Choose a project to view its defects." />
        ) : loading ? (
          <LoadingBlock label="Loading defects" />
        ) : items.length === 0 ? (
          <EmptyState title="No defects found" hint="Report a defect or adjust the filters." action={<button className="btn btn-primary" onClick={() => setShowCreate(true)}>Report defect</button>} />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Title</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Assignee</th>
                    <th>Linked runs</th>
                    <th>Reported</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr key={row.id} className="clickable" onClick={() => navigate(`/defects/${row.id}`)}>
                      <td className="mono">{row.display_key}</td>
                      <td className="cell-title">{row.title}</td>
                      <td>{severityBadge(row.severity)}</td>
                      <td>{statusBadge(row.status)}</td>
                      <td>{row.assignee_name ?? <span className="muted">unassigned</span>}</td>
                      <td>{row.linked_executions}</td>
                      <td className="muted">{new Date(row.created_at).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={meta} onChange={setPage} />
          </>
        )}
      </div>

      {showCreate && (
        <Modal title="Report defect" onClose={() => setShowCreate(false)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={submitCreate}>
            <Field label="Title" htmlFor="def-title" required>
              <input id="def-title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required minLength={3} maxLength={300} />
            </Field>
            <Field label="Severity" htmlFor="def-sev" required>
              <select id="def-sev" value={form.severity} onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))}>
                {SEVERITIES.filter(Boolean).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label="Description" htmlFor="def-desc">
              <textarea id="def-desc" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} maxLength={8000} />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Report defect'}</button>
            </div>
          </form>
        </Modal>
      )}
      {!user && null}
    </>
  );
}
