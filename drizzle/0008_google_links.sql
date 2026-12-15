CREATE TABLE "google_links" (
	"kind" text NOT NULL,
	"item_id" text NOT NULL,
	"calendar_id" text NOT NULL,
	"google_event_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "google_links_kind_item_id_pk" PRIMARY KEY("kind","item_id")
);
--> statement-breakpoint
ALTER TABLE "google_links" ADD CONSTRAINT "google_links_calendar_id_account_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."account_calendars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "google_links_event_idx" ON "google_links" USING btree ("calendar_id","google_event_id");