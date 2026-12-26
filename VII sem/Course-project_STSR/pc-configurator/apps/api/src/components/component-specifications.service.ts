import { specificationValues } from './specification-values';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ComponentSpecification } from './entities/component-specification.entity';
import { Component } from './entities/component.entity';
import { CategoryRequirement } from './entities/category-requirement.entity';
import { prepareSpecifications } from './required-specifications';

type Values = Record<string, unknown>;

@Injectable()
export class ComponentSpecificationsService {
  constructor(
    @InjectRepository(ComponentSpecification) private readonly specifications: Repository<ComponentSpecification>,
  ) {}

  async saveComponent(fields: Partial<Component>, buildValues: (existing: Values) => Values, sourceName: string, mode: 'manual' | 'import' = 'manual') {
    return this.specifications.manager.transaction(async manager => {
      const components = manager.getRepository(Component);
      const current = fields.id ? await components.findOne({
        where: { id: fields.id }, lock: { mode: 'pessimistic_write' },
      }) : null;
      if (fields.id && !current) throw new NotFoundException('Комплектующая не найдена');
      const model = fields.model?.trim() ?? current?.model;
      if (!model) throw new BadRequestException('Укажите модель комплектующей.');
      if (!current || model.toLowerCase() !== current.model.trim().toLowerCase()) {
        await this.ensureModelAvailable(manager, model, current?.id);
      }
      const categoryId = fields.categoryId ?? current?.categoryId;
      if (!categoryId) throw new BadRequestException('Укажите категорию комплектующей');
      const requirements = await manager.findBy(CategoryRequirement, { categoryId });
      if (!requirements.length) throw new BadRequestException('Для категории не заданы обязательные характеристики');
      const previous = current ? await manager.findBy(ComponentSpecification, { componentId: current.id }) : [];
      const values = buildValues(specificationValues(previous));
      const { required, missing } = prepareSpecifications(requirements, values, mode === 'manual');
      if (missing.length) throw new BadRequestException('Заполните обязательные характеристики: ' + missing.join(', '));
      const component = await components.save(components.create({
        ...fields, model, categoryId,
      }));
      const byKey = new Map(requirements.map(field => [field.key, field.id]));
      const oldByKey = new Map(previous.map(row => [row.key.toLowerCase(), row]));
      const entries = new Map<string, ComponentSpecification>();
      // Apply canonical entries last, including when the source used different casing.
      for (const [key, value] of [...Object.entries(values), ...Object.entries(required)]) {
        const name = key.trim();
        if (!name || value === null || value === undefined || value === '') continue;
        const old = oldByKey.get(name.toLowerCase());
        const valueJson = JSON.stringify(value);
        entries.set(name.toLowerCase(), manager.create(ComponentSpecification, {
          id: old?.id, componentId: component.id, key: name, valueJson,
          sourceName: old?.valueJson === valueJson ? old.sourceName : sourceName,
          requirementId: Object.prototype.hasOwnProperty.call(required, name) ? byKey.get(name) : null,
        }));
      }
      const removed = previous.filter(row => !entries.has(row.key.toLowerCase()));
      if (removed.length) await manager.delete(ComponentSpecification, removed.map(row => row.id));
      const changed = [...entries.entries()].filter(([key, row]) => {
        const old = oldByKey.get(key);
        return !old || old.key !== row.key || old.valueJson !== row.valueJson || old.requirementId !== row.requirementId;
      }).map(([, row]) => row);
      if (changed.length) await manager.save(ComponentSpecification, changed, { chunk: 200 });
      return component;
    });
  }

  private async ensureModelAvailable(manager: EntityManager, model: string, currentId?: string) {
    // Serialize model creation and renames across manual saves and import workers.
    // Older databases may already contain matching model names.
    await manager.query(`
      DECLARE @result int;
      EXEC @result = sys.sp_getapplock @Resource = 'pc-configurator:model-registration',
        @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
      IF @result < 0 THROW 51000, 'Cannot acquire the component model lock', 1;
    `);
    const matches = manager.createQueryBuilder(Component, 'component')
      .where('LOWER(TRIM(component.model)) = LOWER(:model)', { model });
    if (currentId) matches.andWhere('component.id <> :currentId', { currentId });
    if (await matches.getExists()) {
      throw new ConflictException(`Комплектующая с моделью «${model}» уже существует в каталоге.`);
    }
  }
}
