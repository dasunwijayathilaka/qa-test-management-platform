-- QA Test Management Platform: initial schema
-- All objects are owned by the project's dedicated database role.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  role          text NOT NULL DEFAULT 'tester' CHECK (role IN ('admin','qa_lead','tester')),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_format CHECK (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  CONSTRAINT users_name_len CHECK (char_length(display_name) BETWEEN 2 AND 120),
  CONSTRAINT users_password_hash_len CHECK (char_length(password_hash) >= 60)
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE qa_projects (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_key text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  defect_seq  integer NOT NULL DEFAULT 0,
  created_by  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT qa_projects_key_format CHECK (project_key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  CONSTRAINT qa_projects_name_len CHECK (char_length(name) BETWEEN 3 AND 120),
  CONSTRAINT qa_projects_defect_seq CHECK (defect_seq >= 0)
);

CREATE TABLE modules (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES qa_projects(id) ON DELETE CASCADE,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT modules_name_len CHECK (char_length(name) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX modules_project_name_unique ON modules (project_id, lower(name));

CREATE TABLE categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES qa_projects(id) ON DELETE CASCADE,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT categories_name_len CHECK (char_length(name) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX categories_project_name_unique ON categories (project_id, lower(name));

CREATE TABLE test_cases (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid NOT NULL REFERENCES qa_projects(id) ON DELETE CASCADE,
  module_id      uuid REFERENCES modules(id) ON DELETE SET NULL,
  category_id    uuid REFERENCES categories(id) ON DELETE SET NULL,
  title          text NOT NULL,
  objective      text NOT NULL DEFAULT '',
  preconditions  text NOT NULL DEFAULT '',
  steps          text[] NOT NULL DEFAULT '{}',
  expected_result text NOT NULL DEFAULT '',
  priority       text NOT NULL DEFAULT 'medium' CHECK (priority IN ('critical','high','medium','low')),
  case_type      text NOT NULL DEFAULT 'functional' CHECK (case_type IN ('functional','regression','smoke','integration','negative','performance','security')),
  is_mandatory   boolean NOT NULL DEFAULT true,
  archived_at    timestamptz,
  created_by     uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT test_cases_title_len CHECK (char_length(title) BETWEEN 3 AND 300),
  CONSTRAINT test_cases_steps_count CHECK (array_length(steps, 1) IS NULL OR array_length(steps, 1) <= 50)
);
CREATE INDEX test_cases_project_idx ON test_cases (project_id) WHERE archived_at IS NULL;
CREATE INDEX test_cases_module_idx ON test_cases (module_id);
CREATE INDEX test_cases_category_idx ON test_cases (category_id);
CREATE INDEX test_cases_title_search_idx ON test_cases USING gin (to_tsvector('english', title));

CREATE TABLE executions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_case_id uuid NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
  project_id   uuid NOT NULL REFERENCES qa_projects(id) ON DELETE CASCADE,
  status       text NOT NULL CHECK (status IN ('pass','fail','blocked','not_run')),
  notes        text NOT NULL DEFAULT '',
  build        text NOT NULL DEFAULT '',
  duration_ms  integer,
  executed_by  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  executed_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT executions_notes_len CHECK (char_length(notes) <= 4000),
  CONSTRAINT executions_build_len CHECK (char_length(build) <= 60),
  CONSTRAINT executions_duration CHECK (duration_ms IS NULL OR (duration_ms >= 0 AND duration_ms <= 86400000))
);
CREATE INDEX executions_case_idx ON executions (test_case_id, executed_at DESC);
CREATE INDEX executions_project_time_idx ON executions (project_id, executed_at DESC);

CREATE TABLE defects (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   uuid NOT NULL REFERENCES qa_projects(id) ON DELETE CASCADE,
  defect_key   integer NOT NULL,
  title        text NOT NULL,
  description  text NOT NULL DEFAULT '',
  severity     text NOT NULL DEFAULT 'major' CHECK (severity IN ('blocker','critical','major','minor','trivial')),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed','rejected')),
  assigned_to  uuid REFERENCES users(id) ON DELETE SET NULL,
  reported_by  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT defects_title_len CHECK (char_length(title) BETWEEN 3 AND 300),
  CONSTRAINT defects_key_positive CHECK (defect_key > 0),
  CONSTRAINT defects_status_resolved CHECK (
    (status IN ('resolved','closed','rejected') AND resolved_at IS NOT NULL)
    OR (status IN ('open','in_progress') AND resolved_at IS NULL)
  )
);
CREATE UNIQUE INDEX defects_project_key_unique ON defects (project_id, defect_key);
CREATE INDEX defects_project_status_idx ON defects (project_id, status);
CREATE INDEX defects_assigned_idx ON defects (assigned_to) WHERE status IN ('open','in_progress');

CREATE TABLE execution_defects (
  execution_id uuid NOT NULL REFERENCES executions(id) ON DELETE RESTRICT,
  defect_id    uuid NOT NULL REFERENCES defects(id) ON DELETE RESTRICT,
  linked_by    uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  linked_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (execution_id, defect_id)
);
CREATE INDEX execution_defects_defect_idx ON execution_defects (defect_id);

-- Database-level integrity: only failed executions may link defects, and both
-- records must belong to the same project. This backstops the API service.
CREATE OR REPLACE FUNCTION check_execution_defect_link() RETURNS trigger AS $$
DECLARE
  v_status text;
  v_exec_project uuid;
  v_def_project uuid;
BEGIN
  SELECT status, project_id INTO v_status, v_exec_project FROM executions WHERE id = NEW.execution_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'execution % does not exist', NEW.execution_id;
  END IF;
  SELECT project_id INTO v_def_project FROM defects WHERE id = NEW.defect_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'defect % does not exist', NEW.defect_id;
  END IF;
  IF v_status <> 'fail' THEN
    RAISE EXCEPTION 'defects may only be linked to failed executions';
  END IF;
  IF v_exec_project <> v_def_project THEN
    RAISE EXCEPTION 'execution and defect must belong to the same project';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER execution_defects_link_check
  BEFORE INSERT OR UPDATE ON execution_defects
  FOR EACH ROW EXECUTE FUNCTION check_execution_defect_link();
