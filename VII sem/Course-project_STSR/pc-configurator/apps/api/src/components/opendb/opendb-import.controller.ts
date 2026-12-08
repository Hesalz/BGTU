import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/auth.guard';
import { AdminGuard } from '../../auth/roles.guard';
import { OpenDbImportService } from './opendb-import.service';
import { RealtimeEventsService } from '../../realtime/realtime-events.service';

@Controller('components/import')
@UseGuards(JwtAuthGuard, AdminGuard)
export class OpenDbImportController {
  constructor(private readonly importer: OpenDbImportService, private readonly events: RealtimeEventsService) {}

  @Post('opendb')
  async importOpenDb() {
    const result = await this.importer.importCatalog();
    this.events.publish('catalog');
    return result;
  }

  @Get('opendb/status')
  status() { return this.importer.getProgress(); }
}
