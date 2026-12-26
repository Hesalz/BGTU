import { QuantityLimitsService } from './quantity-limits.service';
import { CategoryRequirement } from './entities/category-requirement.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Component } from './entities/component.entity';
import { Category } from './entities/category.entity';
import { ComponentSpecification } from './entities/component-specification.entity';
import { ComponentOffer } from './entities/component-offer.entity';
import { ComponentImage } from './entities/component-image.entity';
import { ComponentSeller } from './entities/component-seller.entity';
import { ComponentOffersService } from './component-offers.service';
import { ComponentImagesService } from './component-images.service';
import { ComponentsController } from './components.controller';
import { CategoriesController } from './categories.controller';
import { ComponentsService } from './components.service';
import { CategoriesService } from './categories.service';
import { AuthModule } from '../auth/auth.module';
import { OpenDbImportController } from './opendb/opendb-import.controller';
import { OpenDbImportService } from './opendb/opendb-import.service';
import { CompatibilityService } from './compatibility.service';
import { CatalogDataImportService } from './catalog-data-import.service';
import { IcecatImagesService } from './icecat-images.service';
import { OnlinerDirectImportService } from './onliner-direct-import.service';
import { OnlinerImagesService } from './onliner-images.service';
import { OnlinerPartNumbersService } from './onliner-part-numbers.service';
import { IcecatSpecificationsService } from './icecat-specifications.service';
import { ComponentSpecificationsService } from './component-specifications.service';
import { ReplacementRecommendationService } from './replacement-recommendation.service';

@Module({
  imports: [TypeOrmModule.forFeature([Component, Category, CategoryRequirement, ComponentSpecification, ComponentOffer, ComponentImage, ComponentSeller]), AuthModule],
  controllers: [ComponentsController, CategoriesController, OpenDbImportController],
  providers: [QuantityLimitsService, ComponentsService, CategoriesService, OpenDbImportService, CompatibilityService, ReplacementRecommendationService, CatalogDataImportService, OnlinerDirectImportService, OnlinerImagesService, OnlinerPartNumbersService, IcecatImagesService, IcecatSpecificationsService, ComponentSpecificationsService, ComponentOffersService, ComponentImagesService],
  exports: [QuantityLimitsService, ComponentsService, CategoriesService, CompatibilityService],
})
export class ComponentsModule {}
