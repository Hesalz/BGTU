import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { ComponentsModule } from '../components/components.module';
import { Component } from '../components/entities/component.entity';
import { Configuration } from './configuration.entity';
import { ConfigurationItem } from './configuration-item.entity';
import { ConfigurationsController } from './configurations.controller';
import { ConfigurationsService } from './configurations.service';

@Module({
  imports: [TypeOrmModule.forFeature([Configuration, ConfigurationItem, Component]), AuthModule, ComponentsModule],
  controllers: [ConfigurationsController],
  providers: [ConfigurationsService],
})
export class ConfigurationsModule {}
