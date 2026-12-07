import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { ComponentOffer } from './component-offer.entity';

@Entity({ name: 'component_sellers' })
export class ComponentSeller {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'nvarchar', length: 160, unique: true })
  name: string;

  @OneToMany(() => ComponentOffer, (offer) => offer.seller)
  offers: ComponentOffer[];
}
