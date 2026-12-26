import { CategoryRequirement } from './category-requirement.entity';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Component } from './component.entity';

/** One atomic, queryable technical property of a component. */
@Entity({ name: 'component_specifications' })
@Unique('UQ_component_specifications_key', ['componentId', 'key'])
export class ComponentSpecification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'component_id', type: 'uniqueidentifier' })
  componentId: string;

  @ManyToOne(() => Component, (component) => component.specificationEntries, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'component_id' })
  component: Component;

  @Column({ name: 'requirement_id', type: 'uniqueidentifier', nullable: true })
  requirementId: string | null;

  @ManyToOne(() => CategoryRequirement, { nullable: true })
  @JoinColumn({ name: 'requirement_id' })
  requirement: CategoryRequirement | null;

  /** Stable machine key used by filters and compatibility rules. */
  @Column({ type: 'nvarchar', length: 160 })
  key: string;

  /** JSON scalar/array/object value, preserving exact source semantics. */
  @Column({ name: 'value_json', type: 'nvarchar', length: 'MAX' })
  valueJson: string;

  @Column({ name: 'source_name', type: 'nvarchar', length: 80, nullable: true })
  sourceName: string | null;
}
