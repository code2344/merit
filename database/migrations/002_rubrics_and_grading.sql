-- Apply manually after 001_api_support.sql. Existing assessment records remain valid.
CREATE TABLE grading_scales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
CREATE TABLE grading_scale_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scale_id uuid NOT NULL REFERENCES grading_scales(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(btrim(label)) > 0),
  position integer NOT NULL CHECK (position >= 0),
  UNIQUE (scale_id, label),
  UNIQUE (scale_id, position)
);
CREATE INDEX grading_scales_user_idx ON grading_scales(user_id);

CREATE TABLE course_criteria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(id),
  code text,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  description text,
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, course_id)
);
CREATE INDEX course_criteria_course_idx ON course_criteria(course_id, position);

CREATE TABLE rubrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id uuid NOT NULL REFERENCES assessments(id),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  relative_weight numeric(10,3) CHECK (relative_weight > 0),
  grading_scale_id uuid REFERENCES grading_scales(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, assessment_id)
);
CREATE INDEX rubrics_assessment_idx ON rubrics(assessment_id, position);

ALTER TABLE courses ADD COLUMN grading_scale_id uuid REFERENCES grading_scales(id);
ALTER TABLE courses ADD COLUMN semester smallint CHECK (semester IN (1, 2));
ALTER TABLE assessments ADD COLUMN student_reflection text;
ALTER TABLE criteria ADD COLUMN rubric_id uuid;
ALTER TABLE criteria ADD COLUMN course_criterion_id uuid REFERENCES course_criteria(id);
ALTER TABLE criteria ADD COLUMN relative_weight numeric(10,3) CHECK (relative_weight > 0);
ALTER TABLE criteria ADD CONSTRAINT criteria_rubric_assessment_fk FOREIGN KEY (rubric_id, assessment_id) REFERENCES rubrics(id, assessment_id);
CREATE INDEX criteria_rubric_idx ON criteria(rubric_id, position);
CREATE INDEX criteria_course_criterion_idx ON criteria(course_criterion_id);

CREATE TABLE criterion_descriptors (
  criterion_id uuid NOT NULL REFERENCES criteria(id) ON DELETE CASCADE,
  rating text NOT NULL CHECK (length(btrim(rating)) > 0),
  description text NOT NULL CHECK (length(btrim(description)) > 0),
  PRIMARY KEY (criterion_id, rating)
);

ALTER TABLE results ADD COLUMN category text NOT NULL DEFAULT 'Overall' CHECK (length(btrim(category)) > 0);
ALTER TABLE results ADD COLUMN rubric_id uuid;
ALTER TABLE results ADD CONSTRAINT results_rubric_assessment_fk FOREIGN KEY (rubric_id, assessment_id) REFERENCES rubrics(id, assessment_id);
CREATE INDEX results_category_idx ON results(assessment_id, rubric_id, category, created_at);

CREATE FUNCTION merit_check_result_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous results%ROWTYPE;
BEGIN
  IF NEW.supersedes_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO previous FROM results WHERE id = NEW.supersedes_id;
  IF NOT FOUND OR previous.assessment_id <> NEW.assessment_id OR previous.rubric_id IS DISTINCT FROM NEW.rubric_id OR previous.category <> NEW.category THEN
    RAISE EXCEPTION 'A result can only revise the same assessment, rubric and category' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    WITH RECURSIVE chain AS (
      SELECT id, supersedes_id FROM results WHERE id = NEW.supersedes_id
      UNION ALL
      SELECT r.id, r.supersedes_id FROM results r JOIN chain c ON r.id = c.supersedes_id
    ) SELECT 1 FROM chain WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Result revisions cannot form a cycle' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER results_revision_guard BEFORE INSERT OR UPDATE OF supersedes_id, assessment_id, rubric_id, category ON results
FOR EACH ROW EXECUTE FUNCTION merit_check_result_revision();


CREATE TABLE rubric_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
CREATE TABLE rubric_template_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES rubric_templates(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, version)
);
CREATE INDEX rubric_templates_user_idx ON rubric_templates(user_id);
CREATE INDEX rubric_template_versions_template_idx ON rubric_template_versions(template_id, version DESC);
