-- CreateTable
CREATE TABLE "noise_daily_districts" (
    "flight_date" VARCHAR(10) NOT NULL,
    "district_code" VARCHAR(16) NOT NULL,
    "district_name" TEXT NOT NULL,
    "sec60" INTEGER NOT NULL DEFAULT 0,
    "sec70" INTEGER NOT NULL DEFAULT 0,
    "sec80" INTEGER NOT NULL DEFAULT 0,
    "person_sec70" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "noise_daily_districts_pkey" PRIMARY KEY ("flight_date","district_code")
);

-- CreateIndex
CREATE INDEX "noise_daily_districts_flight_date_idx" ON "noise_daily_districts"("flight_date");
