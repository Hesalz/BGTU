import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class RemoveComponentFlags1798243200000 implements MigrationInterface {
  async up(db: QueryRunner) {
    if (!await db.hasTable('components')) return;
    const archived = await db.hasColumn('components', 'is_archived');
    const complete = await db.hasColumn('components', 'specifications_complete');

    // Do not silently publish hidden records when upgrading an older database.
    const hidden = [
      ...(archived ? ['is_archived = 1'] : []),
      ...(complete ? ['specifications_complete IS NULL', 'specifications_complete = 0'] : []),
    ];
    if (!hidden.length) return;
    const rows = await db.query(`SELECT TOP (1) id FROM components WHERE ${hidden.join(' OR ')}`);
    if (rows.length) {
      throw new Error('Перед удалением флагов проверьте архивные и неполные записи в таблице components.');
    }

    if (archived) await db.dropColumn('components', 'is_archived');
    if (complete) await db.dropColumn('components', 'specifications_complete');
  }

  async down(db: QueryRunner) {
    if (!await db.hasTable('components')) return;
    if (!await db.hasColumn('components', 'is_archived')) {
      await db.addColumn('components', new TableColumn({ name: 'is_archived', type: 'bit', default: '0' }));
    }
    if (!await db.hasColumn('components', 'specifications_complete')) {
      await db.addColumn('components', new TableColumn({ name: 'specifications_complete', type: 'bit', isNullable: true }));
      await db.query('UPDATE components SET specifications_complete = 1');
    }
  }
}
