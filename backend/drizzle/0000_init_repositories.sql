CREATE TABLE `coverage_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`repository_id` text NOT NULL,
	`commit_sha` text NOT NULL,
	`environment_fingerprint` text NOT NULL,
	`test_count` integer NOT NULL,
	`failed_test_count` integer NOT NULL,
	`failed_suite_count` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`repository_id`) REFERENCES `repositories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coverage_reports_repository_commit` ON `coverage_reports` (`repository_id`,`commit_sha`);--> statement-breakpoint
CREATE INDEX `coverage_reports_repository_created_at` ON `coverage_reports` (`repository_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `file_coverage` (
	`report_id` text NOT NULL,
	`path` text NOT NULL,
	`statements_covered` integer NOT NULL,
	`statements_total` integer NOT NULL,
	`branches_covered` integer NOT NULL,
	`branches_total` integer NOT NULL,
	`functions_covered` integer NOT NULL,
	`functions_total` integer NOT NULL,
	`lines_covered` integer NOT NULL,
	`lines_total` integer NOT NULL,
	`uncovered_lines` text,
	PRIMARY KEY(`report_id`, `path`),
	FOREIGN KEY (`report_id`) REFERENCES `coverage_reports`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `improvements` (
	`job_id` text PRIMARY KEY NOT NULL,
	`repository_id` text NOT NULL,
	`target_path` text NOT NULL,
	`baseline` text,
	`candidate` text,
	`validation` text,
	`pull_request` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`repository_id`) REFERENCES `repositories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `improvements_repository_created_at` ON `improvements` (`repository_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`repository_id` text NOT NULL,
	`type` text NOT NULL,
	`target` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`stage` text,
	`attempts` integer NOT NULL,
	`commit_sha` text,
	`file_count` integer,
	`byte_count` integer,
	`failure_code` text,
	`failure_message` text,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	FOREIGN KEY (`repository_id`) REFERENCES `repositories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_active_per_target` ON `jobs` (`repository_id`,`type`,`target`) WHERE status in ('queued', 'running');--> statement-breakpoint
CREATE INDEX `jobs_status_created_at` ON `jobs` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `repositories` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repositories_owner_name_unique` ON `repositories` (lower("owner"),lower("name"));--> statement-breakpoint
CREATE TABLE `test_variables` (
	`repository_id` text NOT NULL,
	`name` text NOT NULL,
	`encrypted_value` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`repository_id`, `name`),
	FOREIGN KEY (`repository_id`) REFERENCES `repositories`(`id`) ON UPDATE no action ON DELETE cascade
);
