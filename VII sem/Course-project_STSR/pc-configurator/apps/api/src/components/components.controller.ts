import { QuantityLimitsService } from './quantity-limits.service';
import { QuantityLimitsDto } from './dto/quantity-limits.dto';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, HttpCode, HttpStatus, UseGuards, UploadedFile, UseInterceptors, BadRequestException, ConflictException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ComponentsService } from './components.service';
import { CreateComponentDto } from './dto/create-component.dto';
import { UpdateComponentDto } from './dto/update-component.dto';
import { QueryComponentsDto } from './dto/query-components.dto';
import { CheckCompatibilityDto } from './dto/check-compatibility.dto';
import { ReplacementRecommendationDto } from './dto/replacement-recommendation.dto';
import { CompatibilityService } from './compatibility.service';
import { ReplacementRecommendationService } from './replacement-recommendation.service';
import { CatalogDataImportService } from './catalog-data-import.service';
import { ImportCatalogDataDto } from './dto/import-catalog-data.dto';
import { IcecatImagesService } from './icecat-images.service';
import { OnlinerDirectImportService } from './onliner-direct-import.service';
import { OpenDbImportService } from './opendb/opendb-import.service';
import { IcecatSpecificationsService } from './icecat-specifications.service';
import { OnlinerPartNumbersService } from './onliner-part-numbers.service';
import { JwtAuthGuard } from '../auth/auth.guard';
import { AdminGuard } from '../auth/roles.guard';
import { RealtimeEventsService } from '../realtime/realtime-events.service';

@Controller('components')
export class ComponentsController {
  private enrichmentStage: 'icecat' = 'icecat';
  private enrichmentRunning = false;
  private enrichmentCancelRequested = false;
  private specificationsEnrichmentRunning = false;
  private specificationsEnrichmentCancelRequested = false;
  private specificationsEnrichmentStage: 'onliner-part-numbers' | 'opendb' | 'icecat-specifications' = 'onliner-part-numbers';

  constructor(private readonly quantities: QuantityLimitsService, private readonly componentsService: ComponentsService, private readonly compatibilityService: CompatibilityService, private readonly replacementRecommendationService: ReplacementRecommendationService, private readonly catalogDataImport: CatalogDataImportService, private readonly onlinerDirectImport: OnlinerDirectImportService, private readonly icecatImages: IcecatImagesService, private readonly onlinerPartNumbers: OnlinerPartNumbersService, private readonly openDb: OpenDbImportService, private readonly icecatSpecifications: IcecatSpecificationsService, private readonly events: RealtimeEventsService) {}

  @Get()
  findAll(@Query() filters: QueryComponentsDto) {
    return this.componentsService.findAll(filters);
  }

  @Post('quantity-limits')
  quantityLimits(@Body() dto: QuantityLimitsDto) {
    return this.quantities.limits(dto.componentIds, dto.candidateIds);
  }

  @Post('compatibility')
  checkCompatibility(@Body() dto: CheckCompatibilityDto) {
    return this.compatibilityService.check(dto.componentIds);
  }

  @Post('compatibility/recommendations')
  replacementRecommendations(@Body() dto: ReplacementRecommendationDto) {
    return this.replacementRecommendationService.recommend(dto.componentIds, dto.targetComponentId, dto.rule);
  }

  @Get('filter-options')
  filterOptions(@Query('categoryId', ParseUUIDPipe) categoryId: string) {
    return this.componentsService.filterOptions(categoryId);
  }

  @Post('import/catalog-data')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async importCatalogData(@Body() dto: ImportCatalogDataDto) {
    const result = await this.catalogDataImport.import(dto);
    this.events.publish('catalog');
    return result;
  }

  @Post('import/catalog-file')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async importCatalogFile(@UploadedFile() file: { originalname: string; mimetype: string; buffer: Buffer } | undefined, @Body('source') source?: string) {
    if (!file) throw new BadRequestException('Выберите CSV- или XLSX-файл прайс-листа.');
    const result = await this.catalogDataImport.importFile(file, source);
    this.events.publish('catalog');
    return result;
  }

  @Post('import/onliner-catalog')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async importOnlinerCatalog() {
    const result = await this.onlinerDirectImport.importCatalog();
    this.events.publish('catalog');
    return result;
  }

  @Get('import/onliner-catalog/status')
  @UseGuards(JwtAuthGuard, AdminGuard)
  onlinerCatalogImportStatus() { return this.onlinerDirectImport.getProgress(); }

  @Post('import/onliner-catalog/cancel')
  @UseGuards(JwtAuthGuard, AdminGuard)
  cancelOnlinerCatalogImport() {
    if (!this.onlinerDirectImport.getProgress().running) return { cancelled: false, message: 'Импорт не запущен.' };
    this.onlinerDirectImport.cancel();
    return { cancelled: true };
  }


  @Post('import/icecat-images')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async importIcecatImages() {
    const result = await this.icecatImages.enrichImages();
    this.events.publish('catalog');
    return result;
  }

  @Get('import/icecat-images/status')
  @UseGuards(JwtAuthGuard, AdminGuard)
  icecatStatus() { return this.icecatImages.getProgress(); }

  @Get('import/specifications-enrichment/status')
  @UseGuards(JwtAuthGuard, AdminGuard)
  specificationsEnrichmentStatus() {
    const progress = this.specificationsEnrichmentStage === 'onliner-part-numbers'
      ? this.onlinerPartNumbers.getProgress()
      : this.specificationsEnrichmentStage === 'opendb'
        ? this.openDb.getProgress()
        : this.icecatSpecifications.getProgress();
    return { ...progress, running: this.specificationsEnrichmentRunning || progress.running, stage: this.specificationsEnrichmentStage };
  }

  @Post('import/specifications-enrichment')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async enrichSpecifications() {
    if (this.specificationsEnrichmentRunning) throw new ConflictException('Дополнение характеристик уже запущено.');
    this.specificationsEnrichmentRunning = true;
    this.specificationsEnrichmentCancelRequested = false;
    this.specificationsEnrichmentStage = 'onliner-part-numbers';
    try {
      // Marketplace titles are often insufficient to identify a product.
      // Obtain the MPN from its own Onliner page first; OpenDB can then match
      // variants reliably instead of guessing from a similar title.
      const onlinerPartNumbers = await this.onlinerPartNumbers.enrich();
      if (this.specificationsEnrichmentCancelRequested) return { onlinerPartNumbers, cancelled: true };
      this.specificationsEnrichmentStage = 'opendb';
      const openDb = await this.openDb.importCatalog();
      if (this.specificationsEnrichmentCancelRequested) return { onlinerPartNumbers, openDb, cancelled: true };
      this.specificationsEnrichmentStage = 'icecat-specifications';
      const icecat = await this.icecatSpecifications.enrichSpecifications();
      return { onlinerPartNumbers, openDb, icecat };
    } finally {
      this.specificationsEnrichmentRunning = false;
      this.events.publish('catalog');
    }
  }

  @Post('import/specifications-enrichment/cancel')
  @UseGuards(JwtAuthGuard, AdminGuard)
  cancelSpecificationsEnrichment() {
    if (!this.specificationsEnrichmentRunning) return { cancelled: false, message: 'Дополнение характеристик не запущено.' };
    this.specificationsEnrichmentCancelRequested = true;
    this.onlinerPartNumbers.cancel();
    this.openDb.cancel();
    this.icecatSpecifications.cancel();
    return { cancelled: true };
  }

  @Get('import/catalog-enrichment/status')
  @UseGuards(JwtAuthGuard, AdminGuard)
  catalogEnrichmentStatus() {
    const progress = this.icecatImages.getProgress();
    return { ...progress, running: this.enrichmentRunning || progress.running, stage: this.enrichmentStage };
  }

  @Post('import/catalog-enrichment')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async enrichCatalog() {
    if (this.enrichmentRunning || this.icecatImages.getProgress().running) throw new ConflictException('Обновление изображений уже запущено.');
    this.enrichmentRunning = true;
    this.enrichmentCancelRequested = false;
    this.enrichmentStage = 'icecat';
    try {
      let icecat: { updated: number; skipped: number; failed: number; error?: string };
      try {
        icecat = await this.icecatImages.enrichImages();
      } catch (error) {
        icecat = { updated: 0, skipped: 0, failed: 0, error: error instanceof Error ? error.message : String(error) };
      }
      return { icecat, cancelled: this.enrichmentCancelRequested };
    } finally {
      this.enrichmentRunning = false;
      this.events.publish('catalog');
    }
  }

  @Post('import/catalog-enrichment/cancel')
  @UseGuards(JwtAuthGuard, AdminGuard)
  cancelCatalogEnrichment() {
    if (!this.enrichmentRunning) return { cancelled: false, message: 'Импорт не запущен.' };
    this.enrichmentCancelRequested = true;
    this.icecatImages.cancel();
    return { cancelled: true };
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.componentsService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, AdminGuard)
  create(@Body() dto: CreateComponentDto) {
    return this.componentsService.create(dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, AdminGuard)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateComponentDto) {
    return this.componentsService.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, AdminGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.componentsService.remove(id);
  }
}
