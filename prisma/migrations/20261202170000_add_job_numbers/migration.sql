ALTER TABLE "JobPost"
ADD COLUMN "jobNumber" SERIAL NOT NULL;

CREATE UNIQUE INDEX "JobPost_jobNumber_key" ON "JobPost"("jobNumber");
