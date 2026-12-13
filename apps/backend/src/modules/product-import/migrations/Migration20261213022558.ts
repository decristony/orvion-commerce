import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213022558 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "product_import_job" ("id" text not null, "status" text check ("status" in ('draft', 'queued', 'processing', 'completed', 'completed_with_errors', 'failed', 'canceled')) not null default 'draft', "mode" text check ("mode" in ('create', 'update', 'upsert', 'stock', 'price')) not null, "file_name" text not null, "file_hash" text not null, "idempotency_key" text not null, "sheet" jsonb not null, "mapping" jsonb not null, "summary" jsonb null, "row_results" jsonb null, "product_results" jsonb null, "total_products" integer not null default 0, "processed_products" integer not null default 0, "created_products" integer not null default 0, "updated_products" integer not null default 0, "created_variants" integer not null default 0, "failed_products" integer not null default 0, "started_at" timestamptz null, "finished_at" timestamptz null, "error" text null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_import_job_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_import_job_deleted_at" ON "product_import_job" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_import_job_idempotency_key" ON "product_import_job" ("idempotency_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_import_job_status" ON "product_import_job" ("status") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "product_import_mapping" ("id" text not null, "name" text not null, "mapping" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "product_import_mapping_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_product_import_mapping_deleted_at" ON "product_import_mapping" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "product_import_job" cascade;`);

    this.addSql(`drop table if exists "product_import_mapping" cascade;`);
  }

}
