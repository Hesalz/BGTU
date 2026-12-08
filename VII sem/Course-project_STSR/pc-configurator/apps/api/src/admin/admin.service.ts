import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { User, UserRole } from '../auth/user.entity';
import { Configuration } from '../configurations/configuration.entity';
import { Component } from '../components/entities/component.entity';
import { Category } from '../components/entities/category.entity';
import { CreateCategoryDto, UpdateCategoryDto } from './admin.dto';
import { RealtimeEventsService } from '../realtime/realtime-events.service';

@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Configuration) private readonly configurations: Repository<Configuration>,
    @InjectRepository(Component) private readonly components: Repository<Component>,
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    private readonly events: RealtimeEventsService,
  ) {}

  async usersList() {
    const [users, rows] = await Promise.all([
      this.users.find({ order: { createdAt: 'DESC' } }),
      this.configurations.find(),
    ]);
    const configurationCounts = new Map<string, number>();
    rows.forEach((row) => configurationCounts.set(row.ownerId, (configurationCounts.get(row.ownerId) ?? 0) + 1));
    return users.map((user) => ({ id: user.id, email: user.email, displayName: user.displayName, avatarUrl: user.avatarUrl, role: user.role, createdAt: user.createdAt, updatedAt: user.updatedAt, configurationCount: configurationCounts.get(user.id) ?? 0 }));
  }

  async setUserRole(id: string, role: UserRole) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('Пользователь не найден');
    if (user.role === 'ADMIN' && role === 'USER' && await this.users.count({ where: { role: 'ADMIN' } }) <= 1) {
      throw new BadRequestException('Нельзя снять роль с последнего администратора');
    }
    user.role = role;
    const saved = await this.users.save(user);
    this.events.publish('administration');
    this.events.publish('profile', saved.id);
    return { id: saved.id, email: saved.email, displayName: saved.displayName, role: saved.role };
  }

  async configurationsList() {
    const rows = await this.configurations.find({ relations: { items: { component: { offers: { seller: true }, specificationEntries: true } } }, order: { updatedAt: 'DESC' } });
    const users = await this.users.find({ where: { id: In([...new Set(rows.map((row) => row.ownerId))]) } });
    const userById = new Map(users.map((user) => [user.id, user]));
    return rows.map((row) => {
      const selected = [...(row.items ?? [])]
        .sort((left, right) => left.position - right.position)
        .flatMap((item) => item.component ? Array.from({ length: item.quantity }, () => item.component) : []);
      const owner = userById.get(row.ownerId);
      return { id: row.id, name: row.name, ownerId: row.ownerId, ownerEmail: owner?.email ?? 'Удалённый пользователь', ownerName: owner?.displayName ?? null, componentCount: selected.length, components: selected, totalPrice: selected.reduce((sum, item) => sum + this.lowestPrice(item), 0), totalPowerW: selected.reduce((sum, item) => sum + this.wattage(item), 0), createdAt: row.createdAt, updatedAt: row.updatedAt };
    });
  }

  categoriesList() { return this.categories.find({ order: { displayOrder: 'ASC', name: 'ASC' } }); }

  async reorderCategories(ids: string[]) {
    const categories = await this.categories.find({ where: { id: In(ids) } });
    if (categories.length !== ids.length) throw new BadRequestException('Категория не найдена');
    await Promise.all(ids.map((id, index) => this.categories.update(id, { displayOrder: index })));
    const result = await this.categoriesList();
    this.events.publish('categories');
    return result;
  }

  async createCategory(dto: CreateCategoryDto) {
    const slug = dto.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug) throw new BadRequestException('Укажите корректный системный идентификатор');
    const result = await this.categories.save(this.categories.create({ slug, name: dto.name.trim(), description: dto.description?.trim() || null }));
    this.events.publish('categories');
    return result;
  }

  async updateCategory(id: string, dto: UpdateCategoryDto) {
    const category = await this.categories.findOne({ where: { id } });
    if (!category) throw new NotFoundException('Категория не найдена');
    if (dto.name !== undefined) category.name = dto.name.trim();
    if (dto.description !== undefined) category.description = dto.description.trim() || null;
    const result = await this.categories.save(category);
    this.events.publish('categories');
    return result;
  }

  async removeCategory(id: string) {
    const category = await this.categories.findOne({ where: { id } });
    if (!category) throw new NotFoundException('Категория не найдена');
    if (await this.components.count({ where: { categoryId: id } })) throw new BadRequestException('Нельзя удалить категорию, пока в ней есть комплектующие');
    await this.categories.remove(category);
    this.events.publish('categories');
  }

  private lowestPrice(component: Component) {
    const prices = (component.offers ?? []).map((offer) => Number(offer.price)).filter((price) => Number.isFinite(price));
    return prices.length ? Math.min(...prices) : 0;
  }

  private wattage(component: Component) {
    const entry = component.specificationEntries?.find((item) => item.key === 'wattage');
    const value = entry ? JSON.parse(entry.valueJson) : null;
    const number = Number(String(value ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/)?.[0]);
    return Number.isFinite(number) ? number : 0;
  }
}
