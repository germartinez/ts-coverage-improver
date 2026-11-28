CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`repository_id` text NOT NULL,
	`type` text NOT NULL,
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
CREATE UNIQUE INDEX `jobs_one_active_per_repository` ON `jobs` (`repository_id`,`type`) WHERE status in ('queued', 'running');--> statement-breakpoint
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
