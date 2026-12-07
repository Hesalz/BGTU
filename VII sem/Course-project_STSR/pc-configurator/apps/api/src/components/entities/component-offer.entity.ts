import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Component } from './component.entity';
import { ComponentSeller } from './component-seller.entity';

@Entity({ name: 'component_offers' })
export class ComponentOffer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'component_id', type: 'uniqueidentifier' })
  componentId: string;

  @ManyToOne(() => Component, (component) => component.offers, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'component_id' })
  component: Component;

  @Column({ name: 'seller_id', type: 'uniqueidentifier' })
  sellerId: string;

  @ManyToOne(() => ComponentSeller, (seller) => seller.offers, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'seller_id' })
  seller: ComponentSeller;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  price: number;

  @Column({ type: 'nvarchar', length: 1000, nullable: true })
  url: string | null;

  @Column({ name: 'source_name', type: 'nvarchar', length: 120, nullable: true })
  sourceName: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2' })
  updatedAt: Date;
}
