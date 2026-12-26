import { CategoryRequirement } from './components/entities/category-requirement.entity';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ComponentsModule } from './components/components.module';
import { HealthModule } from './health/health.module';
import { Component } from './components/entities/component.entity';
import { ComponentSpecification } from './components/entities/component-specification.entity';
import { ComponentOffer } from './components/entities/component-offer.entity';
import { ComponentImage } from './components/entities/component-image.entity';
import { ComponentSeller } from './components/entities/component-seller.entity';
import { Category } from './components/entities/category.entity';
import { User } from './auth/user.entity';
import { AuthModule } from './auth/auth.module';
import { Configuration } from './configurations/configuration.entity';
import { ConfigurationItem } from './configurations/configuration-item.entity';
import { ConfigurationsModule } from './configurations/configurations.module';
import { AdminModule } from './admin/admin.module';
import { RealtimeModule } from './realtime/realtime.module';
import { ComponentPrice1797897600000 } from './migrations/1797897600000-ComponentPrice';
import { RemoveComponentFlags1798243200000 } from './migrations/1798243200000-RemoveComponentFlags';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'mssql' as const,
        host: config.get<string>('DB_HOST', 'localhost'),
        port: Number(config.get<string>('DB_PORT', '1433')),
        username: config.get<string>('DB_USERNAME', 'sa'),
        password: config.get<string>('DB_PASSWORD', ''),
        database: config.get<string>('DB_DATABASE', 'PCConfigurator'),
        entities: [Component, Category, CategoryRequirement, ComponentSpecification, ComponentOffer, ComponentImage, ComponentSeller, User, Configuration, ConfigurationItem],
        migrations: [ComponentPrice1797897600000, RemoveComponentFlags1798243200000],
        migrationsRun: true,
        synchronize: config.get<string>('DB_SYNCHRONIZE', 'false') === 'true',
        options: {
          encrypt: true,
          trustServerCertificate: true,
        },
        connectionTimeout: 30000,
        requestTimeout: 30000,
      }),
    }),
    HealthModule,
    RealtimeModule,
    AuthModule,
    ComponentsModule,
    ConfigurationsModule,
    AdminModule,
  ],
})
export class AppModule {}
