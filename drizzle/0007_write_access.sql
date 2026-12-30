ALTER TABLE "account_calendars" ADD COLUMN "editable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_accounts" ADD COLUMN "can_write" boolean DEFAULT false NOT NULL;