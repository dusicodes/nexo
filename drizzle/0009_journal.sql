ALTER TABLE "notes" ADD COLUMN "journal_day" text;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_journal_day_unique" UNIQUE("journal_day");