-- ADR-0006: an Event in a Google calendar is a plain Google Event. An Event
-- pushed under ADR-0003 keeps its Google copy; its nexo copy goes. A pushed
-- Task only loses its link (google_links is dropped by the next migration).
DELETE FROM "events" WHERE "id"::text IN (SELECT "item_id" FROM "google_links" WHERE "kind" = 'event');
