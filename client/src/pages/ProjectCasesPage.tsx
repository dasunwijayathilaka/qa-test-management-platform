import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage, type PageMeta } from '../api';
import { useAuth } from '../auth';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Field,
  LoadingBlock,
  Modal,
  Pagination,
  priorityBadge,
  SuccessBanner,
  statusBadge
} from '../components/ui';

interface Taxonomy {
  id: string;
  name: string;
  case_count: number;
}

interface CaseRow {
  id: string;
  title: string;
  objective: string;
  preconditions: string;
  steps: string[];
  expected_result: string;
  priority: string;
  case_type: string;
  module_id: string | null;
  category_id: string | null;
  module_name: string | null;
  category_name: string | null;
  is_mandatory: boolean;
  archived_at: string | null;
  last_status: string | null;
  run_count: number;
  created_by_name: string;
  updated_at: string;
}

interface ProjectInfo {
  id: string;
  project_key: string;
  name: string;
  description: string;
}

const PRIORITIES = ['', 'critical', 'high', 'medium', 'low'];
const TYPES = ['', 'functional', 'regression', 'smoke', 'integration', 'negative', 'performance', 'security'];
const STATUSES = ['', 'pass', 'fail', 'blocked', 'not_run', 'unexecuted'];

const emptyForm = {
  title: '',
  objective: '',
  preconditions: '',
  steps: [] as string[],
  expectedResult: '',
  priority: 'medium',
  caseType: 'functional',
  isMandatory: true,
  moduleId: '',
  categoryId: ''
};

export default function ProjectCasesPage() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManageTaxonomy = user!.role === 'admin' || user!.role === 'qa_lead';

  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [modules, setModules] = useState<Taxonomy[]>([]);
  const [categories, setCategories] = useState<Taxonomy[]>([]);
  const [items, setItems] = useState<CaseRow[]>([]);
  const [meta, setMeta] = useState<PageMeta>({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ query: '', moduleId: '', categoryId: '', priority: '', caseType: '', status: '', archived: 'false' });
  const [draft, setDraft] = useState(filters);

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<CaseRow | null>(null);
  const [deleting, setDeleting] = useState<CaseRow | null>(null);
  const [showTaxonomy, setShowTaxonomy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [stepDraft, setStepDraft] = useState('');
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '10',
        query: filters.query,
        moduleId: filters.moduleId,
        categoryId: filters.categoryId,
        priority: filters.priority,
        caseType: filters.caseType,
        status: filters.status,
        archived: filters.archived
      });
      const [info, mods, cats, list] = await Promise.all([
        api.get<ProjectInfo>(`/api/projects/${projectId}`),
        api.get<Taxonomy[]>(`/api/projects/${projectId}/modules`),
        api.get<Taxonomy[]>(`/api/projects/${projectId}/categories`),
        api.list<CaseRow>(`/api/projects/${projectId}/cases?${qs.toString()}`)
      ]);
      setProject(info);
      setModules(mods);
      setCategories(cats);
      setItems(list.data);
      setMeta(list.meta);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, page, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setForm(emptyForm);
    setStepDraft('');
    setFormError('');
    setShowCreate(true);
  };

  const openEdit = (row: CaseRow) => {
    setForm({
      title: row.title,
      objective: row.objective ?? '',
      preconditions: row.preconditions ?? '',
      steps: row.steps ?? [],
      expectedResult: row.expected_result ?? '',
      priority: row.priority,
      caseType: row.case_type,
      isMandatory: row.is_mandatory,
      moduleId: row.module_id ?? '',
      categoryId: row.category_id ?? ''
    });
    setStepDraft('');
    setFormError('');
    setEditing(row);
  };

  const submitForm = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFormError('');
    const payload = {
      title: form.title.trim(),
      objective: form.objective.trim(),
      preconditions: form.preconditions.trim(),
      steps: form.steps,
      expectedResult: form.expectedResult.trim(),
      priority: form.priority,
      caseType: form.caseType,
      isMandatory: form.isMandatory,
      moduleId: form.moduleId || null,
      categoryId: form.categoryId || null
    };
    try {
      if (editing) await api.patch(`/api/cases/${editing.id}`, payload);
      else await api.post(`/api/projects/${projectId}/cases`, payload);
      setShowCreate(false);
      setEditing(null);
      setNotice(editing ? 'Test case updated.' : 'Test case created.');
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleArchive = async (row: CaseRow) => {
    setError('');
    try {
      if (row.archived_at) await api.post(`/api/cases/${row.id}/unarchive`);
      else await api.post(`/api/cases/${row.id}/archive`);
      setNotice(row.archived_at ? 'Test case restored.' : 'Test case archived.');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(`/api/cases/${deleting.id}`);
      setDeleting(null);
      setNotice('Test case deleted.');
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
          <nav className="muted" aria-label="Breadcrumb">
            <Link to="/projects">Projects</Link> / {project?.project_key ?? '…'}
          </nav>
          <h1>{project?.name ?? 'Project'}</h1>
          <p className="subtitle">{project?.description}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {canManageTaxonomy && (
            <button className="btn btn-ghost" onClick={() => setShowTaxonomy(true)}>
              Modules & categories
            </button>
          )}
          <button className="btn btn-primary" onClick={openCreate}>
            New test case
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={notice} onDismiss={() => setNotice('')} />

      <div className="filters">
        <div className="field search">
          <label htmlFor="f-query">Search</label>
          <input id="f-query" value={draft.query} placeholder="Title or objective" onChange={(e) => setDraft((f) => ({ ...f, query: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') { setFilters(draft); setPage(1); } }} />
        </div>
        <div className="field">
          <label htmlFor="f-module">Module</label>
          <select id="f-module" value={draft.moduleId} onChange={(e) => setDraft((f) => ({ ...f, moduleId: e.target.value }))}>
            <option value="">All</option>
            {modules.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-category">Category</label>
          <select id="f-category" value={draft.categoryId} onChange={(e) => setDraft((f) => ({ ...f, categoryId: e.target.value }))}>
            <option value="">All</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-priority">Priority</label>
          <select id="f-priority" value={draft.priority} onChange={(e) => setDraft((f) => ({ ...f, priority: e.target.value }))}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{p || 'All'}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-type">Type</label>
          <select id="f-type" value={draft.caseType} onChange={(e) => setDraft((f) => ({ ...f, caseType: e.target.value }))}>
            {TYPES.map((t) => (
              <option key={t} value={t}>{t || 'All'}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-status">Last status</label>
          <select id="f-status" value={draft.status} onChange={(e) => setDraft((f) => ({ ...f, status: e.target.value }))}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s === 'unexecuted' ? 'unexecuted' : s || 'All'}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-archived">Show</label>
          <select id="f-archived" value={draft.archived} onChange={(e) => setDraft((f) => ({ ...f, archived: e.target.value }))}>
            <option value="false">Active</option>
            <option value="true">Archived</option>
          </select>
        </div>
        <button className="btn btn-ghost" onClick={() => { setFilters(draft); setPage(1); }}>Apply</button>
      </div>

      <div className="card">
        {loading ? (
          <LoadingBlock label="Loading test cases" />
        ) : items.length === 0 ? (
          <EmptyState title="No test cases found" hint="Adjust the filters or create a new test case." action={<button className="btn btn-primary" onClick={openCreate}>New test case</button>} />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Module</th>
                    <th>Priority</th>
                    <th>Type</th>
                    <th>Last status</th>
                    <th>Runs</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="cell-title">{row.title}</div>
                        <div className="cell-sub">{row.category_name ?? 'Uncategorised'} · by {row.created_by_name}</div>
                      </td>
                      <td>{row.module_name ?? <span className="muted">—</span>}</td>
                      <td>{priorityBadge(row.priority)}</td>
                      <td className="muted">{row.case_type}</td>
                      <td>{row.archived_at ? <span className="badge badge-muted">archived</span> : statusBadge(row.last_status)}</td>
                      <td>{row.run_count}</td>
                      <td>
                        <div className="row-actions">
                          <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/cases/${row.id}`)}>Open</button>
                          <button className="btn btn-ghost btn-sm" onClick={() => openEdit(row)}>Edit</button>
                          {canManageTaxonomy && (
                            <button className="btn btn-ghost btn-sm" onClick={() => void toggleArchive(row)}>
                              {row.archived_at ? 'Restore' : 'Archive'}
                            </button>
                          )}
                          {canManageTaxonomy && (
                            <button className="btn btn-danger btn-sm" onClick={() => setDeleting(row)}>Delete</button>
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

      {(showCreate || editing) && (
        <Modal title={editing ? 'Edit test case' : 'New test case'} onClose={() => { setShowCreate(false); setEditing(null); }} wide>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={submitForm}>
            <Field label="Title" htmlFor="c-title" required>
              <input id="c-title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required minLength={3} maxLength={300} />
            </Field>
            <div className="form-grid">
              <Field label="Module" htmlFor="c-module">
                <select id="c-module" value={form.moduleId} onChange={(e) => setForm((f) => ({ ...f, moduleId: e.target.value }))}>
                  <option value="">Unassigned</option>
                  {modules.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Category" htmlFor="c-category">
                <select id="c-category" value={form.categoryId} onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}>
                  <option value="">Unassigned</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Priority" htmlFor="c-priority" required>
                <select id="c-priority" value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </Field>
              <Field label="Type" htmlFor="c-type" required>
                <select id="c-type" value={form.caseType} onChange={(e) => setForm((f) => ({ ...f, caseType: e.target.value }))}>
                  {TYPES.filter(Boolean).map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Objective" htmlFor="c-objective">
              <textarea id="c-objective" value={form.objective} onChange={(e) => setForm((f) => ({ ...f, objective: e.target.value }))} />
            </Field>
            <Field label="Preconditions" htmlFor="c-pre">
              <textarea id="c-pre" value={form.preconditions} onChange={(e) => setForm((f) => ({ ...f, preconditions: e.target.value }))} />
            </Field>
            <Field label="Steps" htmlFor="c-steps" hint="Add one step at a time">
              <div className="inline-form" style={{ marginBottom: 6 }}>
                <input
                  id="c-steps"
                  value={stepDraft}
                  placeholder="e.g. Open the checkout page"
                  onChange={(e) => setStepDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (stepDraft.trim()) {
                        setForm((f) => ({ ...f, steps: [...f.steps, stepDraft.trim()] }));
                        setStepDraft('');
                      }
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    if (stepDraft.trim()) {
                      setForm((f) => ({ ...f, steps: [...f.steps, stepDraft.trim()] }));
                      setStepDraft('');
                    }
                  }}
                >
                  Add step
                </button>
              </div>
              {form.steps.length > 0 && (
                <ol className="steps-list">
                  {form.steps.map((s, i) => (
                    <li key={`${s}-${i}`}>
                      {s}{' '}
                      <button type="button" className="btn-link" onClick={() => setForm((f) => ({ ...f, steps: f.steps.filter((_, idx) => idx !== i) }))}>
                        remove
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </Field>
            <Field label="Expected result" htmlFor="c-expected">
              <textarea id="c-expected" value={form.expectedResult} onChange={(e) => setForm((f) => ({ ...f, expectedResult: e.target.value }))} />
            </Field>
            <div className="field">
              <label htmlFor="c-mandatory">
                <input id="c-mandatory" type="checkbox" checked={form.isMandatory} onChange={(e) => setForm((f) => ({ ...f, isMandatory: e.target.checked }))} style={{ width: 'auto', marginRight: 8 }} />
                Mandatory for release sign-off
              </label>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => { setShowCreate(false); setEditing(null); }}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : editing ? 'Save changes' : 'Create test case'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {showTaxonomy && projectId && (
        <Modal title="Modules & categories" onClose={() => setShowTaxonomy(false)} wide>
          <TaxonomyManager
            projectId={projectId}
            modules={modules}
            categories={categories}
            onChanged={() => { setNotice('Taxonomy updated.'); void load(); }}
          />
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete test case"
          message={
            <>
              Delete <strong>{deleting.title}</strong>? Cases with execution history cannot be deleted - archive them
              instead.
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

function TaxonomyManager({
  projectId,
  modules,
  categories,
  onChanged
}: {
  projectId: string;
  modules: Taxonomy[];
  categories: Taxonomy[];
  onChanged: () => void;
}) {
  const [moduleDraft, setModuleDraft] = useState('');
  const [categoryDraft, setCategoryDraft] = useState('');
  const [error, setError] = useState('');

  const add = async (kind: 'modules' | 'categories', name: string) => {
    if (!name.trim()) return;
    setError('');
    try {
      await api.post(`/api/projects/${projectId}/${kind}`, { name: name.trim() });
      onChanged();
      if (kind === 'modules') setModuleDraft('');
      else setCategoryDraft('');
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const remove = async (kind: 'modules' | 'categories', id: string) => {
    setError('');
    try {
      await api.delete(`/api/projects/${projectId}/${kind}/${id}`);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <>
      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <div className="grid-2">
        <section>
          <h3>Modules</h3>
          <div className="inline-form" style={{ marginBottom: 10 }}>
            <Field label="New module" htmlFor="new-module">
              <input id="new-module" value={moduleDraft} onChange={(e) => setModuleDraft(e.target.value)} />
            </Field>
            <button className="btn btn-primary btn-sm" onClick={() => void add('modules', moduleDraft)}>Add</button>
          </div>
          <ul className="steps-list">
            {modules.map((m) => (
              <li key={m.id}>
                {m.name} <span className="muted">({m.case_count})</span>{' '}
                <button className="btn-link" onClick={() => void remove('modules', m.id)}>remove</button>
              </li>
            ))}
            {modules.length === 0 && <li className="muted">No modules yet.</li>}
          </ul>
        </section>
        <section>
          <h3>Categories</h3>
          <div className="inline-form" style={{ marginBottom: 10 }}>
            <Field label="New category" htmlFor="new-category">
              <input id="new-category" value={categoryDraft} onChange={(e) => setCategoryDraft(e.target.value)} />
            </Field>
            <button className="btn btn-primary btn-sm" onClick={() => void add('categories', categoryDraft)}>Add</button>
          </div>
          <ul className="steps-list">
            {categories.map((c) => (
              <li key={c.id}>
                {c.name} <span className="muted">({c.case_count})</span>{' '}
                <button className="btn-link" onClick={() => void remove('categories', c.id)}>remove</button>
              </li>
            ))}
            {categories.length === 0 && <li className="muted">No categories yet.</li>}
          </ul>
        </section>
      </div>
    </>
  );
}
