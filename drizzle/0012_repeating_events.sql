ALTER TABLE "events" ADD COLUMN "rule" text;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "exceptions" text DEFAULT '[]' NOT NULL;