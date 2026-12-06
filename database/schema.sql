-- Adminer 6.3.0 PostgreSQL 17.11 dump

CREATE SCHEMA IF NOT EXISTS "public";
COMMENT ON SCHEMA "public" IS 'standard public schema';
SET search_path TO "public";

CREATE TABLE "assessments" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "course_id" uuid NOT NULL,
    "title" text NOT NULL,
    "description" text,
    "assessment_type" text,
    "status" text DEFAULT 'pending' NOT NULL,
    "assigned_date" date,
    "due_at" timestamptz,
    "max_marks" numeric(8,2),
    "weighting" numeric(5,2),
    "source_url" text,
    "notes" text,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "updated_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "assessments_max_marks_check" CHECK ((max_marks > (0)::numeric)),
    CONSTRAINT "assessments_weighting_check" CHECK (((weighting >= (0)::numeric) AND (weighting <= (100)::numeric))),
    CONSTRAINT "assessments_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'submitted'::text, 'marked'::text, 'exempt'::text, 'cancelled'::text]))),
    CONSTRAINT "assessments_title_check" CHECK ((length(TRIM(BOTH FROM title)) > 0))
);

CREATE INDEX assessments_course_idx ON "assessments" USING btree (course_id);

CREATE INDEX assessments_due_idx ON "assessments" USING btree (due_at);


CREATE TABLE "attachments" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "assessment_id" uuid NOT NULL,
    "submission_id" uuid,
    "result_id" uuid,
    "filename" text NOT NULL,
    "storage_key" text NOT NULL,
    "mime_type" text NOT NULL,
    "size_bytes" bigint NOT NULL,
    "sha256" character(64),
    "category" text DEFAULT 'other' NOT NULL,
    "description" text,
    "uploaded_at" timestamptz DEFAULT now() NOT NULL,
    "status" text DEFAULT 'pending' NOT NULL,
    "completed_at" timestamptz,
    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attachments_size_bytes_check" CHECK ((size_bytes >= 0)),
    CONSTRAINT "attachments_check" CHECK ((num_nonnulls(submission_id, result_id) <= 1)),
    CONSTRAINT "attachments_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'ready'::text, 'failed'::text]))),
    CONSTRAINT "attachments_completion_check" CHECK (((status <> 'ready'::text) OR ((completed_at IS NOT NULL) AND (sha256 IS NOT NULL))))
);

CREATE UNIQUE INDEX attachments_storage_key_key ON "attachments" USING btree (storage_key);

CREATE INDEX attachments_assessment_idx ON "attachments" USING btree (assessment_id);

CREATE INDEX attachments_submission_idx ON "attachments" USING btree (submission_id);

CREATE INDEX attachments_result_idx ON "attachments" USING btree (result_id);


CREATE TABLE "courses" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "name" text NOT NULL,
    "course_code" text,
    "academic_year" smallint NOT NULL,
    "year_level" smallint,
    "teacher" text,
    "level" smallint,
    "credit_points" integer,
    "colour" text,
    "description" text,
    "archived" boolean DEFAULT false NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "user_id" uuid NOT NULL,
    CONSTRAINT "courses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "courses_year_check" CHECK (((academic_year >= 1900) AND (academic_year <= 9999))),
    CONSTRAINT "courses_year_level_check" CHECK (((year_level >= 0) AND (year_level <= 12))),
    CONSTRAINT "courses_credit_points_check" CHECK ((credit_points >= 0)),
    CONSTRAINT "courses_name_check" CHECK ((length(TRIM(BOTH FROM name)) > 0))
);

CREATE INDEX courses_user_year_idx ON "courses" USING btree (user_id, academic_year);


CREATE TABLE "criteria" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "assessment_id" uuid NOT NULL,
    "code" text,
    "title" text NOT NULL,
    "description" text,
    "max_marks" numeric(8,2),
    "weighting" numeric(5,2),
    "position" integer DEFAULT '0' NOT NULL,
    CONSTRAINT "criteria_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "criteria_max_marks_check" CHECK ((max_marks > (0)::numeric)),
    CONSTRAINT "criteria_weighting_check" CHECK (((weighting >= (0)::numeric) AND (weighting <= (100)::numeric))),
    CONSTRAINT "criteria_position_check" CHECK (("position" >= 0))
);

CREATE UNIQUE INDEX criteria_id_assessment_unique ON "criteria" USING btree (id, assessment_id);

CREATE INDEX criteria_assessment_idx ON "criteria" USING btree (assessment_id);


CREATE TABLE "criterion_results" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "criterion_id" uuid NOT NULL,
    "result_id" uuid NOT NULL,
    "rating" text,
    "marks_awarded" numeric(8,2),
    "feedback" text,
    "assessment_id" uuid NOT NULL,
    CONSTRAINT "criterion_results_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "criterion_results_marks_check" CHECK ((marks_awarded >= (0)::numeric))
);

CREATE UNIQUE INDEX criterion_results_criterion_id_result_id_key ON "criterion_results" USING btree (criterion_id, result_id);

CREATE INDEX criterion_results_result_idx ON "criterion_results" USING btree (result_id);


CREATE TABLE "password_reset_tokens" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "user_id" uuid NOT NULL,
    "token_hash" character(64) NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "expires_at" timestamptz NOT NULL,
    "used_at" timestamptz,
    "created_by" uuid NOT NULL,
    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "password_reset_tokens_check" CHECK ((expires_at > created_at)),
    CONSTRAINT "password_reset_tokens_check1" CHECK ((used_at >= created_at))
);

CREATE UNIQUE INDEX password_reset_tokens_token_hash_key ON "password_reset_tokens" USING btree (token_hash);

CREATE INDEX password_reset_tokens_user_idx ON "password_reset_tokens" USING btree (user_id);


CREATE TABLE "results" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "assessment_id" uuid NOT NULL,
    "marks_awarded" numeric(8,2),
    "max_marks" numeric(8,2),
    "grade" text,
    "feedback" text,
    "marker" text,
    "marked_at" date,
    "received_at" timestamptz,
    "supersedes_id" uuid,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "results_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "results_marks_awarded_check" CHECK ((marks_awarded >= (0)::numeric)),
    CONSTRAINT "results_max_marks_check" CHECK ((max_marks > (0)::numeric)),
    CONSTRAINT "results_no_self_supersede" CHECK ((supersedes_id <> id))
);

CREATE UNIQUE INDEX results_id_assessment_unique ON "results" USING btree (id, assessment_id);

CREATE INDEX results_assessment_idx ON "results" USING btree (assessment_id);

CREATE INDEX results_supersedes_idx ON "results" USING btree (supersedes_id);


CREATE TABLE "sessions" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "user_id" uuid NOT NULL,
    "token_hash" character(64) NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "expires_at" timestamptz NOT NULL,
    "last_seen_at" timestamptz DEFAULT now() NOT NULL,
    "user_agent" text,
    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sessions_check" CHECK ((expires_at > created_at))
);

CREATE UNIQUE INDEX sessions_token_hash_key ON "sessions" USING btree (token_hash);

CREATE INDEX sessions_user_id_idx ON "sessions" USING btree (user_id);

CREATE INDEX sessions_expires_at_idx ON "sessions" USING btree (expires_at);


CREATE TABLE "submissions" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "assessment_id" uuid NOT NULL,
    "version" integer DEFAULT '1' NOT NULL,
    "submission_type" text DEFAULT 'final' NOT NULL,
    "submitted_at" timestamptz,
    "submission_url" text,
    "notes" text,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "submissions_version_check" CHECK ((version > 0)),
    CONSTRAINT "submissions_type_check" CHECK ((submission_type = ANY (ARRAY['draft'::text, 'final'::text, 'resubmission'::text])))
);

CREATE UNIQUE INDEX submissions_assessment_id_version_key ON "submissions" USING btree (assessment_id, version);

CREATE UNIQUE INDEX submissions_id_assessment_unique ON "submissions" USING btree (id, assessment_id);


CREATE TABLE "users" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "username" text NOT NULL,
    "email" text NOT NULL,
    "display_name" text NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "password_hash" text NOT NULL,
    "role" text DEFAULT 'user' NOT NULL,
    "enabled" boolean DEFAULT true NOT NULL,
    "must_change_password" boolean DEFAULT false NOT NULL,
    "updated_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "users_role_check" CHECK ((role = ANY (ARRAY['user'::text, 'admin'::text])))
);

CREATE UNIQUE INDEX users_username_key ON "users" USING btree (username);

CREATE UNIQUE INDEX users_email_key ON "users" USING btree (email);

CREATE UNIQUE INDEX users_email_lower_idx ON "users" USING btree (lower(email));

CREATE UNIQUE INDEX users_username_lower_idx ON "users" USING btree (lower(username));


ALTER TABLE ONLY "assessments" ADD CONSTRAINT "assessments_course_id_fkey" FOREIGN KEY (course_id) REFERENCES "courses"(id);

ALTER TABLE ONLY "attachments" ADD CONSTRAINT "attachments_assessment_id_fkey" FOREIGN KEY (assessment_id) REFERENCES "assessments"(id);
ALTER TABLE ONLY "attachments" ADD CONSTRAINT "attachments_result_assessment_fk" FOREIGN KEY (result_id, assessment_id) REFERENCES "results"(id, assessment_id);
ALTER TABLE ONLY "attachments" ADD CONSTRAINT "attachments_result_id_fkey" FOREIGN KEY (result_id) REFERENCES "results"(id);
ALTER TABLE ONLY "attachments" ADD CONSTRAINT "attachments_submission_assessment_fk" FOREIGN KEY (submission_id, assessment_id) REFERENCES "submissions"(id, assessment_id);
ALTER TABLE ONLY "attachments" ADD CONSTRAINT "attachments_submission_id_fkey" FOREIGN KEY (submission_id) REFERENCES "submissions"(id);

ALTER TABLE ONLY "courses" ADD CONSTRAINT "courses_user_id_fkey" FOREIGN KEY (user_id) REFERENCES "users"(id);

ALTER TABLE ONLY "criteria" ADD CONSTRAINT "criteria_assessment_id_fkey" FOREIGN KEY (assessment_id) REFERENCES "assessments"(id);

ALTER TABLE ONLY "criterion_results" ADD CONSTRAINT "criterion_results_criterion_assessment_fk" FOREIGN KEY (criterion_id, assessment_id) REFERENCES "criteria"(id, assessment_id);
ALTER TABLE ONLY "criterion_results" ADD CONSTRAINT "criterion_results_criterion_id_fkey" FOREIGN KEY (criterion_id) REFERENCES "criteria"(id);
ALTER TABLE ONLY "criterion_results" ADD CONSTRAINT "criterion_results_result_assessment_fk" FOREIGN KEY (result_id, assessment_id) REFERENCES "results"(id, assessment_id);
ALTER TABLE ONLY "criterion_results" ADD CONSTRAINT "criterion_results_result_id_fkey" FOREIGN KEY (result_id) REFERENCES "results"(id);

ALTER TABLE ONLY "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_created_by_fkey" FOREIGN KEY (created_by) REFERENCES "users"(id);
ALTER TABLE ONLY "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY (user_id) REFERENCES "users"(id) ON DELETE CASCADE;

ALTER TABLE ONLY "results" ADD CONSTRAINT "results_assessment_id_fkey" FOREIGN KEY (assessment_id) REFERENCES "assessments"(id);
ALTER TABLE ONLY "results" ADD CONSTRAINT "results_supersedes_assessment_fk" FOREIGN KEY (supersedes_id, assessment_id) REFERENCES "results"(id, assessment_id);
ALTER TABLE ONLY "results" ADD CONSTRAINT "results_supersedes_id_fkey" FOREIGN KEY (supersedes_id) REFERENCES "results"(id);

ALTER TABLE ONLY "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES "users"(id) ON DELETE CASCADE;

ALTER TABLE ONLY "submissions" ADD CONSTRAINT "submissions_assessment_id_fkey" FOREIGN KEY (assessment_id) REFERENCES "assessments"(id);

-- 2026-12-04 04:03:48 UTC