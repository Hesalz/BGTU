import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Component } from './component.entity';

@Entity({ name: 'component_images' })
@Unique('UQ_component_images_position', ['componentId', 'position'])
export class ComponentImage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'component_id', type: 'uniqueidentifier' })
  componentId: string;

  @ManyToOne(() => Component, (component) => component.images, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'component_id' })
  component: Component;

  @Column({ type: 'int' })
  position: number;

  @Column({ type: 'nvarchar', length: 1000 })
  url: string;

  @Column({ name: 'preview_url', type: 'nvarchar', length: 1000, nullable: true })
  previewUrl: string | null;
}
