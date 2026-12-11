ALTER TABLE "Admin" ADD COLUMN "lastLogin" TIMESTAMP(3);

CREATE TABLE "login_events" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "loggedInAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "userAgent" TEXT,
    CONSTRAINT "login_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "login_events_loggedInAt_idx" ON "login_events"("loggedInAt");
CREATE INDEX "login_events_adminId_idx" ON "login_events"("adminId");

ALTER TABLE "login_events" ADD CONSTRAINT "login_events_adminId_fkey"
FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE;
