import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage, type PageMeta } from '../api';
import { useAuth } from '../auth';
import { ConfirmDialog, EmptyState, ErrorBanner, Field, LoadingBlock, Modal, Pagination, SuccessBanner } from '../components/ui';

interface Project {
  id: string;
  project_key: string;
  name: string;
  description: string;
  case_count: number;
  open_defects: number;
}

export default function ProjectsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canManage = user!.role === 'admin' || user!.role === 'qa_lead';

  const [items, setItems] = useState<Project[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({ projectKey: '', name: '', description: '' });
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api.list<Project>(`/api/projects?page=${page}&pageSize=10&query=${encodeURIComponent(query)}`);
      setItems(result.data);
      setMeta(result.meta);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setForm({ projectKey: '', name: '', description: '' });
    setFormError('');
    setShowCreate(true);
  };

  const openEdit = (project: Project) => {
    setForm({ projectKey: project.project_key, name: project.name, description: project.description });
    setFormError('');
    setEditing(project);
  };

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      await api.post('/api/projects', {
        projectKey: form.projectKey.trim().toUpperCase(),
        name: form.name.trim(),
        description: form.description.trim()
      });
      setShowCreate(false);
      setNotice('Project created.');
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError('');
    try {
      await api.patch(`/api/projects/${editing.id}`, { name: form.name.trim(), description: form.description.trim() });
      setEditing(null);
      setNotice('Project updated.');
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/api/projects/${deleting.id}`);
      setDeleting(null);
      setNotice('Project deleted.');
      await load();
    } catch (err) {
      setDeleting(null);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="subtitle">Each project groups test cases, executions and defects.</p>
        </div>
        {canManage && (
          <button className="btn btn-primary" onClick={openCreate}>
            New project
          </button>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={notice} onDismiss={() => setNotice('')} />

      <div className="filters">
        <div className="field search">
          <label htmlFor="project-search">Search</label>
          <input
            id="project-search"
            value={search}
            placeholder="Name, key or description"
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setQuery(search.trim());
                setPage(1);
              }
            }}
          />
        </div>
        <button
          className="btn btn-ghost"
          onClick={() => {
            setQuery(search.trim());
            setPage(1);
          }}
        >
          Apply
        </button>
        {query && (
          <button
            className="btn btn-ghost"
            onClick={() => {
              setSearch('');
              setQuery('');
              setPage(1);
            }}
          >
            Clear
          </button>
        )}
      </div>

      <div className="card">
        {loading ? (
          <LoadingBlock label="Loading projects" />
        ) : items.length === 0 ? (
          <EmptyState
            title={query ? 'No projects match your search' : 'No projects yet'}
            hint={query ? 'Try different keywords.' : 'Create your first project to begin.'}
            action={
              canManage && !query ? (
                <button className="btn btn-primary" onClick={openCreate}>
                  New project
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Name</th>
                    <th>Test cases</th>
                    <th>Open defects</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((project) => (
                    <tr key={project.id}>
                      <td className="mono">{project.project_key}</td>
                      <td>
                        <div className="cell-title">{project.name}</div>
                        <div className="cell-sub">{project.description}</div>
                      </td>
                      <td>{project.case_count}</td>
                      <td>{project.open_defects}</td>
                      <td>
                        <div className="row-actions">
                          <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/projects/${project.id}`)}>
                            Open
                          </button>
                          {canManage && (
                            <button className="btn btn-ghost btn-sm" onClick={() => openEdit(project)}>
                              Edit
                            </button>
                          )}
                          {user!.role === 'admin' && (
                            <button className="btn btn-danger btn-sm" onClick={() => setDeleting(project)}>
                              Delete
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
      </div>

      {showCreate && (
        <Modal title="New project" onClose={() => setShowCreate(false)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={submitCreate}>
            <div className="form-grid">
              <Field label="Project key" htmlFor="pkey" required hint="2-10 uppercase characters">
                <input
                  id="pkey"
                  value={form.projectKey}
                  onChange={(e) => setForm((f) => ({ ...f, projectKey: e.target.value.toUpperCase() }))}
                  required
                  maxLength={10}
                />
              </Field>
              <Field label="Name" htmlFor="pname" required>
                <input id="pname" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required minLength={3} />
              </Field>
            </div>
            <Field label="Description" htmlFor="pdesc">
              <textarea id="pdesc" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </Field>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy}>
                {busy ? 'Creating…' : 'Create project'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal title={`Edit ${editing.project_key}`} onClose={() => setEditing(null)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={submitEdit}>
            <Field label="Name" htmlFor="ename" required>
              <input id="ename" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required minLength={3} />
            </Field>
            <Field label="Description" htmlFor="edesc">
              <textarea id="edesc" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </Field>
            <p className="muted" style={{ fontSize: '0.82rem' }}>
              The project key is immutable because defect identifiers reference it.
            </p>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete project"
          message={
            <>
              Delete <strong>{deleting.project_key} · {deleting.name}</strong>? Projects containing test cases or defects
              are protected and must be cleaned up first.
            </>
          }
          confirmLabel="Delete"
          busy={busy}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
}
