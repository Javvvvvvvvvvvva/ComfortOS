CREATE TABLE `service_events` (
	`slot` integer PRIMARY KEY NOT NULL,
	`occurred_ms` integer NOT NULL,
	`trace` text NOT NULL,
	`operation` text NOT NULL,
	`status` integer NOT NULL,
	`latency_ms` integer NOT NULL,
	`outcome` text NOT NULL,
	`candidate_count` integer,
	`routing_requests` integer,
	`limited_data` integer,
	`buildings_ok` integer,
	`observation_fresh` integer,
	`alerts_available` integer,
	`provider_auth_errors` integer NOT NULL,
	`provider_rate_limits` integer NOT NULL
);
