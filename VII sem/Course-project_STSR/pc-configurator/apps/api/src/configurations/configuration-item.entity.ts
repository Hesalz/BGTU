import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Component } from '../components/entities/component.entity';
import { Configuration } from './configuration.entity';

@Entity({ name: 'configuration_components' })
@Unique('UQ_configuration_components_position', ['configurationId', 'position'])
@Unique('UQ_configuration_components_component', ['configurationId', 'componentId'])
export class ConfigurationItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'configuration_id', type: 'uniqueidentifier' })
  configurationId: string;

  @ManyToOne(() => Configuration, (configuration) => configuration.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'configuration_id' })
  configuration: Configuration;

  @Column({ name: 'component_id', type: 'uniqueidentifier' })
  componentId: string;

  @ManyToOne(() => Component)
  @JoinColumn({ name: 'component_id' })
  component: Component;

  @Column({ type: 'int' })
  position: number;

  @Column({ type: 'int', default: 1 })
  quantity: number;
}
