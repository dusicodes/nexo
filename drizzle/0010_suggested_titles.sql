ALTER TABLE "notes" ADD COLUMN "suggested_title" text;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "title_asked" boolean DEFAULT false NOT NULL;