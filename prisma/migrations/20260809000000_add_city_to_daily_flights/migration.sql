-- Add city column to daily_flights to distinguish SP vs RJ records
ALTER TABLE "daily_flights" ADD COLUMN "city" VARCHAR(2) NOT NULL DEFAULT 'SP';

-- Index to speed up city-filtered queries
CREATE INDEX "daily_flights_city_flight_date_idx" ON "daily_flights"("city", "flight_date");
