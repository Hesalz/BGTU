import { MigrationInterface, QueryRunner } from 'typeorm';

export class ComponentPrice1797897600000 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasTable('components')) return; // A new installation creates the current schema.
    if (!await db.hasColumn('components', 'price')) {
      await db.query('ALTER TABLE components ADD price decimal(12,2) NULL');
    }
    if (!await db.hasTable('component_offers')) return;
    await db.query(`
      UPDATE c SET price = COALESCE(p.entered_price, c.price, p.store_price)
      FROM components c JOIN (
        SELECT o.component_id, MIN(o.price) AS store_price,
               MAX(CASE WHEN o.source_name IS NULL AND s.name = @0 THEN o.price END) AS entered_price
        FROM component_offers o JOIN component_sellers s ON s.id = o.seller_id
        GROUP BY o.component_id
      ) p ON p.component_id = c.id;
      DELETE o FROM component_offers o JOIN component_sellers s ON s.id = o.seller_id
      WHERE o.source_name IS NULL AND s.name = @0;
      DELETE s FROM component_sellers s WHERE s.name = @0
        AND NOT EXISTS (SELECT 1 FROM component_offers o WHERE o.seller_id = s.id);
    `, ['Цена администратора']);
  }

  async down(): Promise<void> {
    throw new Error('Восстановление предыдущей модели цен требует резервной копии базы.');
  }
}
