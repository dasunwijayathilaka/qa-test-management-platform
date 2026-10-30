import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth, type Role } from '../auth';
import { Badge, ErrorBanner, Field, LoadingBlock, Modal, SuccessBanner } from '../components/ui';

interface UserRow {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  isActive: boolean;
}

const EMPTY = { email: '', password: '', displayName: '', role: 'tester' as Role };

export default function UsersPage() {
  const { user: me, refresh } = useAuth();
  const [items, setItems] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await api.get<UserRow[]>('/api/auth/users'));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      await api.post('/api/auth/users', {
        email: form.email.trim(),
        password: form.password,
        displayName: form.displayName.trim(),
        role: form.role
      });
      setShowCreate(false);
      setForm(EMPTY);
      setNotice('User created.');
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
      const body: Record<string, unknown> = { displayName: form.displayName.trim(), role: form.role };
      if (form.password) body.password = form.password;
      await api.patch(`/api/auth/users/${editing.id}`, body);
      setEditing(null);
      setNotice('User updated.');
      if (editing.id === me!.id) await refresh();
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (row: UserRow) => {
    setError('');
    try {
      await api.patch(`/api/auth/users/${row.id}`, { isActive: !row.isActive });
      setNotice(row.isActive ? `${row.displayName} deactivated.` : `${row.displayName} activated.`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (me?.role !== 'admin') {
    return (
      <div className="card empty-state">
        <h2>Access denied</h2>
        <p>User administration is restricted to administrators.</p>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p className="subtitle">Accounts and roles. Deactivating a user revokes all of their sessions.</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => {
            setForm(EMPTY);
            setFormError('');
            setShowCreate(true);
          }}
        >
          New user
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />
      <SuccessBanner message={notice} onDismiss={() => setNotice('')} />

      <div className="card">
        {loading ? (
          <LoadingBlock label="Loading users" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-title">
                      {row.displayName}
                      {row.id === me!.id && <span className="cell-sub"> (you)</span>}
                    </td>
                    <td>{row.email}</td>
                    <td>
                      <Badge kind={row.role === 'admin' ? 'info' : row.role === 'qa_lead' ? 'warning' : 'muted'}>
                        {row.role.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td>
                      <Badge kind={row.isActive ? 'success' : 'danger'}>{row.isActive ? 'active' : 'inactive'}</Badge>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setForm({ email: row.email, password: '', displayName: row.displayName, role: row.role });
                            setFormError('');
                            setEditing(row);
                          }}
                        >
                          Edit
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={() => void toggleActive(row)}>
                          {row.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <Modal title="New user" onClose={() => setShowCreate(false)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={submitCreate}>
            <div className="form-grid">
              <Field label="Full name" htmlFor="uname" required>
                <input id="uname" value={form.displayName} onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))} required minLength={2} />
              </Field>
              <Field label="Email" htmlFor="uemail" required>
                <input id="uemail" type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} required />
              </Field>
              <Field label="Role" htmlFor="urole" required>
                <select id="urole" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}>
                  <option value="tester">Tester</option>
                  <option value="qa_lead">QA lead</option>
                  <option value="admin">Administrator</option>
                </select>
              </Field>
              <Field label="Password" htmlFor="upass" required hint="At least 8 characters">
                <input id="upass" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} required minLength={8} />
              </Field>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={busy}>
                {busy ? 'Creating…' : 'Create user'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal title={`Edit ${editing.displayName}`} onClose={() => setEditing(null)}>
          <ErrorBanner message={formError} onDismiss={() => setFormError('')} />
          <form onSubmit={submitEdit}>
            <Field label="Full name" htmlFor="euname" required>
              <input id="euname" value={form.displayName} onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))} required minLength={2} />
            </Field>
            <Field label="Role" htmlFor="eurole" required>
              <select id="eurole" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}>
                <option value="tester">Tester</option>
                <option value="qa_lead">QA lead</option>
                <option value="admin">Administrator</option>
              </select>
            </Field>
            <Field label="New password" htmlFor="eupass" hint="Leave blank to keep the current password">
              <input id="eupass" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} minLength={8} />
            </Field>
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
    </>
  );
}
