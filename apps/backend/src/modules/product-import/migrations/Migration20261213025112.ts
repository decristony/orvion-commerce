import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261213025112 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "product_import_job" add column if not exists "images" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "product_import_job" drop column if exists "images";`);
  }

}
