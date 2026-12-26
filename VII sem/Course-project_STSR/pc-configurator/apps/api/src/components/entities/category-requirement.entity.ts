import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Category } from './category.entity';

@Entity({ name: 'category_required_specifications' })
@Unique('UQ_category_required_specifications_key', ['categoryId', 'key'])
export class CategoryRequirement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'category_id', type: 'uniqueidentifier' })
  categoryId: string;

  @ManyToOne(() => Category, category => category.requiredSpecifications, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'category_id' })
  category: Category;

  @Column({ type: 'nvarchar', length: 160 })
  key: string;

  @Column({ type: 'nvarchar', length: 160 })
  label: string;

  @Column({ type: 'nvarchar', length: 24 })
  kind: string;

  @Column({ type: 'nvarchar', length: 24, nullable: true })
  condition: string | null;
}
