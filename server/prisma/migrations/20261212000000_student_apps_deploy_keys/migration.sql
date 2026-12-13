-- CreateTable
CREATE TABLE "App" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "disabled_at" DATETIME,
    CONSTRAINT "App_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DeployKey" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "key_type" TEXT NOT NULL,
    "public_key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "bits" INTEGER,
    "generated" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" DATETIME,
    "revoked_at" DATETIME,
    CONSTRAINT "DeployKey_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Cohort" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "google_ou_path" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signup_passphrase" TEXT,
    "signup_passphrase_grant_llm_proxy" BOOLEAN NOT NULL DEFAULT false,
    "signup_passphrase_grant_apps" BOOLEAN NOT NULL DEFAULT false,
    "signup_passphrase_expires_at" DATETIME,
    "signup_passphrase_created_at" DATETIME,
    "signup_passphrase_created_by" INTEGER
);
INSERT INTO "new_Cohort" ("created_at", "google_ou_path", "id", "name", "signup_passphrase", "signup_passphrase_created_at", "signup_passphrase_created_by", "signup_passphrase_expires_at", "signup_passphrase_grant_llm_proxy") SELECT "created_at", "google_ou_path", "id", "name", "signup_passphrase", "signup_passphrase_created_at", "signup_passphrase_created_by", "signup_passphrase_expires_at", "signup_passphrase_grant_llm_proxy" FROM "Cohort";
DROP TABLE "Cohort";
ALTER TABLE "new_Cohort" RENAME TO "Cohort";
CREATE UNIQUE INDEX "Cohort_name_key" ON "Cohort"("name");
CREATE TABLE "new_User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "display_name" TEXT NOT NULL,
    "primary_email" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'student',
    "created_via" TEXT NOT NULL,
    "cohort_id" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "approval_status" TEXT NOT NULL DEFAULT 'approved',
    "onboarding_completed" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "username" TEXT,
    "password_hash" TEXT,
    "laptop_password_hash" TEXT,
    "notification_email" TEXT,
    "allows_oauth_client" BOOLEAN NOT NULL DEFAULT false,
    "allows_llm_proxy" BOOLEAN NOT NULL DEFAULT false,
    "allows_apps" BOOLEAN NOT NULL DEFAULT false,
    "allows_league_account" BOOLEAN NOT NULL DEFAULT false,
    "allows_laptop_account" BOOLEAN NOT NULL DEFAULT true,
    "laptop_roster_dirty" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "User_cohort_id_fkey" FOREIGN KEY ("cohort_id") REFERENCES "Cohort" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_User" ("allows_laptop_account", "allows_league_account", "allows_llm_proxy", "allows_oauth_client", "approval_status", "cohort_id", "created_at", "created_via", "display_name", "id", "is_active", "laptop_password_hash", "laptop_roster_dirty", "notification_email", "onboarding_completed", "password_hash", "primary_email", "role", "updated_at", "username") SELECT "allows_laptop_account", "allows_league_account", "allows_llm_proxy", "allows_oauth_client", "approval_status", "cohort_id", "created_at", "created_via", "display_name", "id", "is_active", "laptop_password_hash", "laptop_roster_dirty", "notification_email", "onboarding_completed", "password_hash", "primary_email", "role", "updated_at", "username" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_primary_email_key" ON "User"("primary_email");
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE INDEX "User_role_idx" ON "User"("role");
CREATE INDEX "User_cohort_id_idx" ON "User"("cohort_id");
CREATE TABLE "new_Group" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "signup_passphrase" TEXT,
    "signup_passphrase_grant_llm_proxy" BOOLEAN NOT NULL DEFAULT false,
    "signup_passphrase_grant_apps" BOOLEAN NOT NULL DEFAULT false,
    "signup_passphrase_expires_at" DATETIME,
    "signup_passphrase_created_at" DATETIME,
    "signup_passphrase_created_by" INTEGER
);
INSERT INTO "new_Group" ("created_at", "description", "id", "name", "signup_passphrase", "signup_passphrase_created_at", "signup_passphrase_created_by", "signup_passphrase_expires_at", "signup_passphrase_grant_llm_proxy", "updated_at") SELECT "created_at", "description", "id", "name", "signup_passphrase", "signup_passphrase_created_at", "signup_passphrase_created_by", "signup_passphrase_expires_at", "signup_passphrase_grant_llm_proxy", "updated_at" FROM "Group";
DROP TABLE "Group";
ALTER TABLE "new_Group" RENAME TO "Group";
CREATE UNIQUE INDEX "Group_name_key" ON "Group"("name");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "App_name_key" ON "App"("name");

-- CreateIndex
CREATE INDEX "App_user_id_idx" ON "App"("user_id");

-- CreateIndex
CREATE INDEX "App_status_idx" ON "App"("status");

-- CreateIndex
CREATE UNIQUE INDEX "DeployKey_fingerprint_key" ON "DeployKey"("fingerprint");

-- CreateIndex
CREATE INDEX "DeployKey_user_id_idx" ON "DeployKey"("user_id");

