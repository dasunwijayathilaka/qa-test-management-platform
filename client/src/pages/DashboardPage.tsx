import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { DonutChart, ExecutionsBarChart, ProgressBar, type DayCount } from '../components/charts';
import { EmptyState, ErrorBanner, LoadingBlock, Spinner, StatCard, statusBadge } from '../components/ui';

interface ProjectOption {
  id: string;
  project_key: string;
  name: string;
}

interface DashboardData {
  totals: {
    projects: number;
    testCases: number;
    executedCases: number;
    passedCases: number;
    failedCases: number;
    blockedCases: number;
    notRunCases: number;
    openDefects: number;
    totalDefects: number;
    criticalOpenDefects: number;
  };
  rates: { coverage: number; passRate: number; failureRate: number };
  byModule: { module_name: string; total: number; executed: number; passed: number }[];
  defectsByStatus: { status: string; count: number }[];
  defectsBySeverity: { severity: string; count: number }[];
  executionsByDay: DayCount[];
  recentExecutions: { id: string; status: string; executed_at: string; test_case_title: string; executor: string }[];
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export default function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const projectId = params.get('project') ?? '';
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [list, dash] = await Promise.all([
        api.list<ProjectOption>('/api/projects?pageSize=100'),
        api.get<DashboardData>(`/api/dashboard${projectId ? `?projectId=${projectId}` : ''}`)
      ]);
      setProjects(list.data);
      setData(dash);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onProjectChange = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('project', value);
    else next.delete('project');
    setParams(next, { replace: true });
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>QA Dashboard</h1>
          <p className="subtitle">Coverage, pass rates and defect health computed from live execution data.</p>
        </div>
        <div className="field" style={{ minWidth: 240, marginBottom: 0 }}>
          <label htmlFor="dash-project">Project</label>
          <select id="dash-project" value={projectId} onChange={(e) => onProjectChange(e.target.value)}>
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_key} · {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError('')} />

      {loading && !data ? (
        <LoadingBlock label="Loading dashboard" />
      ) : !data ? (
        <EmptyState title="No data yet" hint="Create a project and test cases to see metrics." />
      ) : (
        <>
          <div className="stats-grid">
            <StatCard label="Test cases" value={data.totals.testCases} hint={`${data.totals.executedCases} executed`} />
            <StatCard label="Coverage" value={pct(data.rates.coverage)} hint={`${data.totals.notRunCases} not run`} tone="info" />
            <StatCard label="Pass rate" value={pct(data.rates.passRate)} hint={`${data.totals.passedCases} passing`} tone="success" />
            <StatCard label="Failing now" value={data.totals.failedCases} hint={`${pct(data.rates.failureRate)} of executed`} tone="danger" />
            <StatCard label="Open defects" value={data.totals.openDefects} hint={`${data.totals.totalDefects} total`} tone="warning" />
            <StatCard
              label="Critical open"
              value={data.totals.criticalOpenDefects}
              hint="blocker or critical severity"
              tone={data.totals.criticalOpenDefects > 0 ? 'danger' : 'success'}
            />
          </div>

          <div className="grid-2">
            <section className="card">
              <div className="card-head">
                <h2>Latest status</h2>
              </div>
              <DonutChart
                centerLabel="cases"
                slices={[
                  { label: 'Pass', value: data.totals.passedCases, color: 'var(--success)' },
                  { label: 'Fail', value: data.totals.failedCases, color: 'var(--danger)' },
                  { label: 'Blocked', value: data.totals.blockedCases, color: 'var(--warning)' },
                  { label: 'Not run', value: data.totals.notRunCases, color: 'var(--surface-3)' }
                ]}
              />
            </section>

            <section className="card">
              <div className="card-head">
                <h2>Executions · last 14 days</h2>
              </div>
              <ExecutionsBarChart data={data.executionsByDay} />
            </section>
          </div>

          <div className="grid-2" style={{ marginTop: 16 }}>
            <section className="card">
              <div className="card-head">
                <h2>Coverage by module</h2>
              </div>
              {data.byModule.length === 0 ? (
                <EmptyState title="No modules" hint="Add modules and test cases to see coverage breakdown." />
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Module</th>
                        <th>Cases</th>
                        <th>Coverage</th>
                        <th>Passing</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byModule.map((m) => (
                        <tr key={m.module_name}>
                          <td className="cell-title">{m.module_name}</td>
                          <td>{m.total}</td>
                          <td style={{ minWidth: 150 }}>
                            <ProgressBar value={m.total === 0 ? 0 : m.executed / m.total} label={`${m.module_name} coverage`} />
                          </td>
                          <td>
                            {m.passed}/{m.executed}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="card">
              <div className="card-head">
                <h2>Recent executions</h2>
              </div>
              {data.recentExecutions.length === 0 ? (
                <EmptyState title="No executions yet" hint="Run a test case to populate history." />
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Test case</th>
                        <th>Status</th>
                        <th>By</th>
                        <th>When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentExecutions.map((e) => (
                        <tr key={e.id}>
                          <td className="cell-title">{e.test_case_title}</td>
                          <td>{statusBadge(e.status)}</td>
                          <td>{e.executor}</td>
                          <td className="muted">{new Date(e.executed_at).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className="card" style={{ marginTop: 16 }}>
            <div className="card-head">
              <h2>Defects</h2>
              {loading && <Spinner size={18} label="Refreshing" />}
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.9rem' }}>
              {data.defectsByStatus.length === 0 && <span className="muted">No defects recorded.</span>}
              {data.defectsByStatus.map((d) => (
                <span key={d.status}>
                  {statusBadge(d.status)} <strong>{d.count}</strong>
                </span>
              ))}
            </div>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Severity</th>
                    {['blocker', 'critical', 'major', 'minor', 'trivial'].map((s) => (
                      <th key={s}>{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="cell-title">Total recorded</td>
                    {['blocker', 'critical', 'major', 'minor', 'trivial'].map((s) => {
                      const count = data.defectsBySeverity.find((d) => d.severity === s)?.count ?? 0;
                      return (
                        <td key={s}>
                          {count === 0 ? <span className="muted">0</span> : count}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
